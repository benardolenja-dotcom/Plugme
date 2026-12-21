import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytesResumable } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BlogPost, Category, MediaAsset, Product, WebsiteContent } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(
  app,
  firebaseConfig.storageBucket ? `gs://${firebaseConfig.storageBucket}` : undefined,
);
export const googleProvider = new GoogleAuthProvider();

const SUPER_ADMIN_EMAIL = 'benardolenja@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInCustomerWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebaseUser() {
  return signOut(auth);
}

export async function checkIsFirebaseAdminUser(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (user.email === SUPER_ADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; contentType: string; ext: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid media payload format.');
  }
  const contentType = match[1];
  const base64 = match[2];
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const ext =
    contentType === 'image/png'
      ? 'png'
      : contentType === 'image/webp'
        ? 'webp'
        : contentType === 'image/svg+xml'
          ? 'svg'
          : contentType === 'video/webm'
            ? 'webm'
            : contentType.startsWith('video/')
              ? 'mp4'
              : 'jpg';
  return {
    blob: new Blob([bytes], { type: contentType }),
    contentType,
    ext,
  };
}

export async function uploadDataUrlToFirebaseStorage(
  dataUrl: string,
  folder: string,
  filenameStem: string,
  onProgress?: (pct: number) => void,
): Promise<{ downloadUrl: string; sizeBytes: number; contentType: string; storagePath: string }> {
  const { blob, contentType, ext } = dataUrlToBlob(dataUrl);
  const safeFolder = folder.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const safeStem = filenameStem.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'media';
  const objectName = `${safeStem}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const storagePath = `plugme/media/${safeFolder}/${objectName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });
    task.on(
      'state_changed',
      (snap) => {
        if (snap.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({ downloadUrl, sizeBytes: blob.size, contentType, storagePath });
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'doc';
}

export async function syncMediaAssetToFirestore(asset: MediaAsset): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const assetId = sanitizeDocId(asset.id);
  const path = `media_assets/${assetId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'media_assets', assetId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data()?.createdAt : null;
    await setDoc(doc(db, 'media_assets', assetId), {
      id: assetId,
      folder: asset.folder,
      title: asset.title.slice(0, 160),
      originalFilename: asset.originalFilename.slice(0, 200),
      mimeType: asset.mimeType.slice(0, 80),
      mediaType: asset.mediaType,
      url: asset.url.slice(0, 2000),
      desktopUrl: asset.desktopUrl.slice(0, 2000),
      mobileUrl: asset.mobileUrl.slice(0, 2000),
      ...(asset.width ? { width: asset.width } : {}),
      ...(asset.height ? { height: asset.height } : {}),
      sizeBytes: Math.max(1, asset.sizeBytes),
      ...(asset.objectPosition ? { objectPosition: asset.objectPosition.slice(0, 60) } : {}),
      uploadedBy: (asset.uploadedBy || auth.currentUser?.email || 'admin').slice(0, 160),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMediaAssetFromFirestore(assetId: string): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const cleanId = sanitizeDocId(assetId);
  const path = `media_assets/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'media_assets', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncWebsiteSettingsToFirestore(content: WebsiteContent): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const path = 'website_settings/published';
  try {
    await setDoc(doc(db, 'website_settings', 'published'), {
      storeName: (content.storeName || 'PLUG ME ACCESSORIES').slice(0, 120),
      slogan: (content.slogan || 'POWER YOUR EVERYDAY.').slice(0, 160),
      logoText: (content.logoText || content.storeName || 'PLUG ME ACCESSORIES').slice(0, 120),
      desktopLogoUrl: (content.desktopLogoUrl || '').slice(0, 2000),
      mobileLogoUrl: (content.mobileLogoUrl || '').slice(0, 2000),
      dailyDealsBannerImage: (content.dailyDealsBannerImage || '').slice(0, 2000),
      flashSalesBannerImage: (content.flashSalesBannerImage || '').slice(0, 2000),
      bestSellersBannerImage: (content.bestSellersBannerImage || '').slice(0, 2000),
      newArrivalsBannerImage: (content.newArrivalsBannerImage || '').slice(0, 2000),
      featuredProductsBannerImage: (content.featuredProductsBannerImage || '').slice(0, 2000),
      aboutPageImage: (content.aboutPageImage || '').slice(0, 2000),
      contactPageImage: (content.contactPageImage || '').slice(0, 2000),
      promoPopupBannerImage: (content.promoPopupBannerImage || '').slice(0, 2000),
      announcementBannerImage: (content.announcementBannerImage || '').slice(0, 2000),
      siteBackgroundImage: (content.siteBackgroundImage || '').slice(0, 2000),
      footerPromoBannerImage: (content.footerPromoBannerImage || '').slice(0, 2000),
      heroBanners: (content.heroBanners || []).slice(0, 12),
      announcementMessages: (content.announcementMessages || []).slice(0, 10),
      featuredBrands: (content.featuredBrands || []).slice(0, 20),
      whatsappNumber: (content.whatsappNumber || '').slice(0, 30),
      contactPhone: (content.contactPhone || '').slice(0, 40),
      contactEmail: (content.contactEmail || '').slice(0, 160),
      locationAddress: (content.locationAddress || '').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncProductToFirestore(product: Product): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const prodId = sanitizeDocId(product.id);
  const path = `products/${prodId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'products', prodId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data()?.createdAt : null;
    await setDoc(doc(db, 'products', prodId), {
      sku: sanitizeDocId(product.sku),
      name: product.name.slice(0, 160),
      slug: product.slug.slice(0, 160),
      brand: product.brand.slice(0, 80),
      modelNumber: (product.modelNumber || '').slice(0, 80),
      categorySlug: product.categorySlug.slice(0, 80),
      subcategory: (product.subcategory || '').slice(0, 80),
      sellingPrice: product.sellingPrice,
      ...(typeof product.originalPrice === 'number' ? { originalPrice: product.originalPrice } : {}),
      stockQuantity: product.stockQuantity,
      lowStockThreshold: product.lowStockThreshold,
      shortDescription: (product.shortDescription || '').slice(0, 500),
      warranty: (product.warranty || '').slice(0, 120),
      isNewArrival: Boolean(product.isNewArrival),
      isBestSeller: Boolean(product.isBestSeller),
      isFeatured: Boolean(product.isFeatured),
      isSpecialOffer: Boolean(product.isSpecialOffer),
      isTrending: Boolean(product.isTrending),
      rating: product.rating,
      reviewCount: product.reviewCount,
      primaryImage: product.primaryImage.slice(0, 2000),
      images: (product.images || [product.primaryImage]).slice(0, 15),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCategoryToFirestore(category: Category): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const catId = sanitizeDocId(category.slug || category.id);
  const path = `categories/${catId}`;
  try {
    await setDoc(doc(db, 'categories', catId), {
      slug: catId,
      name: category.name.slice(0, 100),
      description: (category.description || '').slice(0, 300),
      subcategories: (category.subcategories || []).slice(0, 30),
      sortOrder: category.sortOrder,
      ...(category.imageUrl !== undefined ? { imageUrl: category.imageUrl.slice(0, 2000) } : {}),
      ...(category.iconImageUrl !== undefined ? { iconImageUrl: category.iconImageUrl.slice(0, 2000) } : {}),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncBlogPostToFirestore(post: BlogPost): Promise<void> {
  if (!(await checkIsFirebaseAdminUser())) return;
  const postId = sanitizeDocId(post.id);
  const path = `blog_posts/${postId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'blog_posts', postId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data()?.createdAt : null;
    await setDoc(doc(db, 'blog_posts', postId), {
      slug: sanitizeDocId(post.slug),
      title: post.title.slice(0, 180),
      category: post.category.slice(0, 80),
      excerpt: (post.excerpt || '').slice(0, 400),
      content: (post.content || '').slice(0, 20000),
      featuredImage: (post.featuredImage || '').slice(0, 2000),
      author: (post.author || 'Plug Me Editorial').slice(0, 100),
      published: Boolean(post.published),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToStorefrontFirestore(handlers: {
  onWebsiteSettings?: (partial: Partial<WebsiteContent>) => void;
  onProductsChanged?: (items: Array<Partial<Product> & { id: string }>) => void;
  onCategoriesChanged?: (items: Array<Partial<Category> & { slug: string }>) => void;
  onBlogPostsChanged?: (items: Array<Partial<BlogPost> & { id: string }>) => void;
}): () => void {
  const unsubs: Array<() => void> = [];

  if (handlers.onWebsiteSettings) {
    const settingsPath = 'website_settings/published';
    unsubs.push(
      onSnapshot(
        doc(db, 'website_settings', 'published'),
        (snap) => {
          if (!snap.exists()) return;
          handlers.onWebsiteSettings?.(snap.data() as Partial<WebsiteContent>);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, settingsPath);
        },
      ),
    );
  }

  if (handlers.onProductsChanged) {
    const productsPath = 'products';
    unsubs.push(
      onSnapshot(
        query(collection(db, productsPath), limit(200)),
        (snap) => {
          if (snap.empty) return;
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Partial<Product>) }));
          handlers.onProductsChanged?.(rows);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, productsPath);
        },
      ),
    );
  }

  if (handlers.onCategoriesChanged) {
    const catPath = 'categories';
    unsubs.push(
      onSnapshot(
        query(collection(db, catPath), limit(50)),
        (snap) => {
          if (snap.empty) return;
          const rows = snap.docs.map((d) => ({ slug: d.id, ...(d.data() as Partial<Category>) }));
          handlers.onCategoriesChanged?.(rows);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, catPath);
        },
      ),
    );
  }

  if (handlers.onBlogPostsChanged) {
    const blogPath = 'blog_posts';
    unsubs.push(
      onSnapshot(
        query(collection(db, blogPath), where('published', '==', true), limit(50)),
        (snap) => {
          if (snap.empty) return;
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Partial<BlogPost>) }));
          handlers.onBlogPostsChanged?.(rows);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, blogPath);
        },
      ),
    );
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export async function saveCustomerPrivateProfile(
  uid: string,
  profile: { fullName: string; phone: string; email?: string; county?: string; town?: string; address?: string },
) {
  const path = `users/${uid}/private/profile`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'private', 'profile'),
      {
        uid,
        fullName: profile.fullName.slice(0, 120),
        phone: profile.phone.slice(0, 24),
        email: (profile.email || '').slice(0, 160),
        county: (profile.county || '').slice(0, 80),
        town: (profile.town || '').slice(0, 120),
        address: (profile.address || '').slice(0, 250),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncOrderToFirestore(order: {
  orderNumber: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  county: string;
  town: string;
  subtotal: number;
  deliveryCost: number;
  discount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
}) {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return;
  const path = `orders/${order.orderNumber}`;
  try {
    await setDoc(doc(db, 'orders', order.orderNumber), {
      orderNumber: order.orderNumber,
      customerUid: auth.currentUser.uid,
      customerName: order.customerName.slice(0, 120),
      customerPhone: order.customerPhone.slice(0, 24),
      county: order.county.slice(0, 80),
      town: order.town.slice(0, 120),
      subtotal: order.subtotal,
      deliveryCost: order.deliveryCost,
      discount: order.discount,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCustomerOrdersFromFirestore(uid: string) {
  const path = 'orders';
  try {
    const q = query(collection(db, path), where('customerUid', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
