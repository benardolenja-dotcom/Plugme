import React, { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { ResilientImage } from '../components/ResilientImage';

const BLOG_CATEGORIES = [
  'All',
  'Technology News',
  'Gadget Reviews',
  'Buying Guides',
  'Smartphone Tips',
  'Product Comparisons',
  'How-To Guides',
  'New Product Releases',
] as const;

export const BlogPage: React.FC<{ slug?: string }> = ({ slug }) => {
  const { blogPosts, products, navigate } = useStore();
  const [selectedCat, setSelectedCat] = useState<string>('All');

  const activePost = useMemo(
    () => (slug ? blogPosts.find((b) => b.slug === slug) : null),
    [blogPosts, slug],
  );

  if (slug && activePost) {
    const related = products.filter((p) => activePost.relatedProductIds.includes(p.id));
    return (
      <div className="max-w-4xl mx-auto px-4 md:px-6 py-10 space-y-8">
        <button
          type="button"
          onClick={() => navigate('/blog')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#075C2A] hover:text-[#16A629] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Blog</span>
        </button>

        <article className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <ResilientImage
            src={activePost.featuredImage}
            alt={activePost.title}
            className="w-full aspect-[16/9] object-cover bg-slate-100"
            fallback={
              <div className="w-full aspect-[16/9] bg-gradient-to-br from-[#075C2A] to-[#05441F] flex items-center justify-center text-[#E8D5A3] font-bold text-lg px-6 text-center">
                {activePost.title}
              </div>
            }
          />
          <div className="p-6 md:p-10 space-y-5">
            <p className="text-xs text-slate-500">
              {activePost.category} · {activePost.author} ·{' '}
              {new Date(activePost.createdAt).toLocaleDateString()}
            </p>
            <h1 className="text-2xl md:text-4xl font-bold text-slate-900 leading-tight">
              {activePost.title}
            </h1>
            <div className="text-sm md:text-base text-slate-700 leading-relaxed whitespace-pre-line">
              {activePost.content}
            </div>
          </div>
        </article>

        {related.length > 0 && (
          <section>
            <h2 className="text-xl font-bold text-slate-900 mb-4">Featured Products in This Guide</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const visiblePosts =
    selectedCat === 'All'
      ? blogPosts
      : blogPosts.filter((b) => b.category === selectedCat);

  return (
    <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-10 space-y-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mb-2">
          Blog &amp; Technology News
        </h1>
        <p className="text-sm text-slate-600">
          Gadget reviews, Kenyan buying guides, smartphone care tips, and product comparisons.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {BLOG_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCat(cat)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors border ${
              selectedCat === cat
                ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                : 'bg-white border-slate-200 text-[#1F2923] hover:border-[#16A629]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {visiblePosts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          No articles published under "{selectedCat}" yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {visiblePosts.map((post) => (
            <article
              key={post.id}
              onClick={() => navigate(`/blog/${post.slug}`)}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden cursor-pointer hover:shadow-md transition-shadow flex flex-col"
            >
              <ResilientImage
                src={post.featuredImage}
                alt={post.title}
                loading="lazy"
                className="aspect-[16/9] w-full object-cover bg-slate-100"
                fallback={
                  <div className="aspect-[16/9] w-full bg-gradient-to-br from-[#075C2A] to-[#05441F] flex items-center justify-center text-[#E8D5A3] font-semibold text-xs px-4 text-center">
                    {post.title}
                  </div>
                }
              />
              <div className="p-5 flex-1 flex flex-col">
                <p className="text-xs text-slate-500 mb-2">
                  {post.category} · {new Date(post.createdAt).toLocaleDateString()}
                </p>
                <h2 className="text-lg font-bold text-slate-900 leading-snug mb-2">
                  {post.title}
                </h2>
                <p className="text-xs text-slate-600 line-clamp-3 mb-4">{post.excerpt}</p>
                <span className="mt-auto text-xs font-semibold text-[#075C2A]">Read Article →</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
