/**
 * Security Rules Verification Suite (Dirty Dozen Invariants)
 * Validates static structural invariants and schema constraints matching firestore.rules.
 */
import fs from 'fs';
import path from 'path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(rulesPath, 'utf-8');

const assertions: Array<{ name: string; pass: boolean }> = [
  {
    name: 'Global default deny catch-all is present',
    pass: rulesContent.includes('match /{document=**}') && rulesContent.includes('allow read, write: if false;'),
  },
  {
    name: 'Email verification is enforced for admin access',
    pass: rulesContent.includes('request.auth.token.email_verified == true'),
  },
  {
    name: 'Path variable hardening (isValidId) is defined and enforced',
    pass: rulesContent.includes('function isValidId(id)') && rulesContent.includes('isValidId(productId)'),
  },
  {
    name: 'Product wholesale costs are isolated from public products',
    pass: rulesContent.includes('match /product_costs/{productId}') && rulesContent.includes('allow get, list: if isAdmin();'),
  },
  {
    name: 'Orders list enforces owner or admin isolation',
    pass: rulesContent.includes('resource.data.customerUid == request.auth.uid'),
  },
  {
    name: 'Server timestamp enforcement is present',
    pass: rulesContent.includes('request.time'),
  },
  {
    name: 'Admin role escalation is restricted to Super Admin',
    pass: rulesContent.includes('match /admins/{adminUid}') && rulesContent.includes('isSuperAdmin()'),
  },
];

const failed = assertions.filter((a) => !a.pass);
if (failed.length > 0) {
  console.error('Security rule verification failed:', failed);
  process.exit(1);
}
console.log(`All ${assertions.length} Firestore security invariants verified.`);
