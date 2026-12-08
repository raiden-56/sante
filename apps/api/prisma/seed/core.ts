import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hash, type Algorithm } from '@node-rs/argon2';
import type { Prisma, PrismaClient, ShopCategory, UnitOfMeasure } from '@prisma/client';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLES, type RoleCode } from '@santhe/shared';
import { SETTING_DEFAULTS } from '../../src/lib/settings.js';
import productImages from './product-images.json' with { type: 'json' };

/** slug → image URL. See product-images.json (each entry records its Pexels source page). */
const PRODUCT_IMAGES: Record<string, string | undefined> = Object.fromEntries(
  (productImages as Array<{ slug: string; imageUrl: string | null }>).filter((e) => e.imageUrl).map((e) => [e.slug, e.imageUrl!]),
);

/**
 * Core development seed for Gadag district (customer-module owner).
 * Idempotent: every row is upserted by a natural key (role code, permission code, email, PIN code,
 * location name, zone name, category/brand/product slug, SKU, warehouse/shop code, coupon code,
 * promotion title). Re-running refreshes catalogue data but never resets live stock quantities,
 * coupon usage or admin-edited settings.
 *
 * Natural keys other seeds can rely on:
 *   users by email (CONTRIBUTING.md), warehouses WH-GDG-01 / WH-RON-01,
 *   shops SHP-GDG-001 (Basavaraj), SHP-GDG-002 (Fathima), SHP-NRG-001 (Prakash), SHP-LKM-001 (Savitri),
 *   SHP-BTG-001 (Iqbal, PENDING), SKUs `SN-<PRODUCT-SLUG>-<n>`.
 */

const DEMO_PASSWORD = 'Santhe@123';
// `Algorithm` is an ambient const enum (unreadable under isolatedModules); 2 = Argon2id.
const ARGON2ID = 2 as Algorithm;

// ───────────────────────────── Reference data ─────────────────────────────

const ROLE_NAMES: Record<RoleCode, [string, string]> = {
  CUSTOMER: ['Customer', 'Shops on SANTHE'],
  RETAILER: ['Retailer', 'Owns an approved local shop'],
  DELIVERY_PARTNER: ['Delivery partner', 'Approved rider'],
  WAREHOUSE_MANAGER: ['Warehouse manager', 'Runs a SANTHE dark store'],
  WAREHOUSE_STAFF: ['Warehouse staff', 'Picks and packs at a dark store'],
  SUPPORT_AGENT: ['Support agent', 'Handles customer tickets'],
  SUPER_ADMIN: ['Super admin', 'Full platform access'],
};

interface DemoUser {
  email: string;
  phone: string;
  fullName: string;
  roles: RoleCode[];
  locale?: 'en' | 'kn';
}

/** Matches CONTRIBUTING.md. Approval-gated roles (RETAILER, DELIVERY_PARTNER) only for approved accounts. */
const USERS: DemoUser[] = [
  { email: 'admin@santhe.local', phone: '+919900000001', fullName: 'Meera Patil', roles: ['SUPER_ADMIN', 'CUSTOMER'] },
  { email: 'support@santhe.local', phone: '+919900000002', fullName: 'Kiran Hiremath', roles: ['SUPPORT_AGENT', 'CUSTOMER'] },
  { email: 'asha@santhe.local', phone: '+919900000010', fullName: 'Asha Kulkarni', roles: ['CUSTOMER'] },
  { email: 'ravi@santhe.local', phone: '+919900000011', fullName: 'Ravi Angadi', roles: ['CUSTOMER'], locale: 'kn' },
  { email: 'basavaraj@santhe.local', phone: '+919900000020', fullName: 'Basavaraj Shettar', roles: ['RETAILER', 'CUSTOMER'] },
  { email: 'fathima@santhe.local', phone: '+919900000021', fullName: 'Fathima Nadaf', roles: ['RETAILER', 'CUSTOMER'] },
  { email: 'prakash@santhe.local', phone: '+919900000022', fullName: 'Prakash Kalburgi', roles: ['RETAILER', 'CUSTOMER'] },
  { email: 'savitri@santhe.local', phone: '+919900000023', fullName: 'Savitri Hosamani', roles: ['RETAILER', 'CUSTOMER'], locale: 'kn' },
  { email: 'iqbal@santhe.local', phone: '+919900000024', fullName: 'Iqbal Mulla', roles: ['CUSTOMER'] },
  { email: 'suresh@santhe.local', phone: '+919900000030', fullName: 'Suresh Patil', roles: ['WAREHOUSE_MANAGER', 'CUSTOMER'] },
  { email: 'lakshmi@santhe.local', phone: '+919900000031', fullName: 'Lakshmi Badiger', roles: ['WAREHOUSE_STAFF', 'CUSTOMER'], locale: 'kn' },
  { email: 'mahesh@santhe.local', phone: '+919900000032', fullName: 'Mahesh Yaligar', roles: ['WAREHOUSE_MANAGER', 'CUSTOMER'] },
  { email: 'manju@santhe.local', phone: '+919900000040', fullName: 'Manjunath Talawar', roles: ['DELIVERY_PARTNER', 'CUSTOMER'], locale: 'kn' },
  { email: 'imran@santhe.local', phone: '+919900000041', fullName: 'Imran Shaikh', roles: ['DELIVERY_PARTNER', 'CUSTOMER'] },
  { email: 'vinod@santhe.local', phone: '+919900000042', fullName: 'Vinod Lamani', roles: ['CUSTOMER'] },
];

const LOCATIONS = [
  { name: 'Gadag-Betageri', nameKn: 'ಗದಗ-ಬೆಟಗೇರಿ', lat: 15.431, lng: 75.635, pins: ['582101', '582102', '582103'], zone: 'Gadag-Betageri City', radiusKm: 6, eta: 15 },
  { name: 'Nargund', nameKn: 'ನರಗುಂದ', lat: 15.723, lng: 75.383, pins: ['582207'], zone: 'Nargund Town', radiusKm: 4, eta: 20 },
  { name: 'Ron', nameKn: 'ರೋಣ', lat: 15.696, lng: 75.731, pins: ['582209'], zone: 'Ron Town', radiusKm: 4, eta: 20 },
  { name: 'Mundargi', nameKn: 'ಮುಂಡರಗಿ', lat: 15.207, lng: 75.884, pins: ['582118'], zone: 'Mundargi Town', radiusKm: 4, eta: 20 },
  { name: 'Shirahatti', nameKn: 'ಶಿರಹಟ್ಟಿ', lat: 15.231, lng: 75.58, pins: ['582120'], zone: 'Shirahatti Town', radiusKm: 4, eta: 20 },
  { name: 'Lakshmeshwar', nameKn: 'ಲಕ್ಷ್ಮೇಶ್ವರ', lat: 15.127, lng: 75.468, pins: ['582116'], zone: 'Lakshmeshwar Town', radiusKm: 4, eta: 20 },
  { name: 'Gajendragad', nameKn: 'ಗಜೇಂದ್ರಗಡ', lat: 15.733, lng: 75.971, pins: ['582114'], zone: 'Gajendragad Town', radiusKm: 4, eta: 20 },
];

/** Zone commercials: ₹25 base (first 2 km), ₹5/km after, free above ₹199, min order ₹99, handling ₹5. */
const ZONE_FEES = {
  baseDeliveryFeePaise: 2500,
  perKmFeePaise: 500,
  freeDeliveryAbovePaise: 19900,
  minOrderPaise: 9900,
  handlingFeePaise: 500,
};

interface CategorySeed {
  slug: string;
  name: string;
  nameKn: string;
  commissionBps: number;
  taxBps: number;
  parent?: string;
  descKn: string;
}

const CATEGORIES: CategorySeed[] = [
  { slug: 'fruits-vegetables', name: 'Fruits & Vegetables', nameKn: 'ಹಣ್ಣು ಮತ್ತು ತರಕಾರಿ', commissionBps: 1200, taxBps: 0, descKn: 'ಸ್ಥಳೀಯ ರೈತರಿಂದ ಪ್ರತಿದಿನ ತರಿಸಿದ ತಾಜಾ ಉತ್ಪನ್ನ.' },
  { slug: 'fresh-vegetables', name: 'Fresh Vegetables', nameKn: 'ತಾಜಾ ತರಕಾರಿ', commissionBps: 1200, taxBps: 0, parent: 'fruits-vegetables', descKn: 'ಗದಗ ಎಪಿಎಂಸಿಯಿಂದ ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ತರಿಸಿದ ತಾಜಾ ತರಕಾರಿ.' },
  { slug: 'fresh-fruits', name: 'Fresh Fruits', nameKn: 'ತಾಜಾ ಹಣ್ಣುಗಳು', commissionBps: 1200, taxBps: 0, parent: 'fruits-vegetables', descKn: 'ಆರಿಸಿದ ತಾಜಾ ಹಣ್ಣುಗಳು, ಗುಣಮಟ್ಟ ಪರಿಶೀಲಿಸಿ ಪ್ಯಾಕ್ ಮಾಡಲಾಗಿದೆ.' },
  { slug: 'dairy-breakfast', name: 'Dairy & Breakfast', nameKn: 'ಹಾಲು ಮತ್ತು ಉಪಾಹಾರ', commissionBps: 1000, taxBps: 500, descKn: 'ಹಾಲು, ಮೊಸರು, ತುಪ್ಪ ಮತ್ತು ಬೆಳಗಿನ ಉಪಾಹಾರಕ್ಕೆ ಬೇಕಾದದ್ದು.' },
  { slug: 'staples', name: 'Staples – Atta, Rice & Dal', nameKn: 'ದಿನಸಿ – ಹಿಟ್ಟು, ಅಕ್ಕಿ, ಬೇಳೆ', commissionBps: 800, taxBps: 500, descKn: 'ಮನೆಯ ಅಡುಗೆಗೆ ಬೇಕಾದ ದಿನಸಿ ಸಾಮಗ್ರಿ.' },
  { slug: 'rice-grains', name: 'Rice & Millets', nameKn: 'ಅಕ್ಕಿ ಮತ್ತು ಸಿರಿಧಾನ್ಯ', commissionBps: 800, taxBps: 500, parent: 'staples', descKn: 'ಸ್ವಚ್ಛಗೊಳಿಸಿದ ಅಕ್ಕಿ, ಜೋಳ ಮತ್ತು ಸಿರಿಧಾನ್ಯಗಳು.' },
  { slug: 'atta-flours', name: 'Atta & Flours', nameKn: 'ಹಿಟ್ಟುಗಳು', commissionBps: 800, taxBps: 500, parent: 'staples', descKn: 'ಹೊಸದಾಗಿ ಬೀಸಿದ ಹಿಟ್ಟುಗಳು.' },
  { slug: 'dals-pulses', name: 'Dals & Pulses', nameKn: 'ಬೇಳೆ ಮತ್ತು ಕಾಳುಗಳು', commissionBps: 800, taxBps: 500, parent: 'staples', descKn: 'ಆರಿಸಿದ ಬೇಳೆ ಮತ್ತು ಕಾಳುಗಳು.' },
  { slug: 'oils-masalas', name: 'Oils & Masalas', nameKn: 'ಎಣ್ಣೆ ಮತ್ತು ಮಸಾಲೆ', commissionBps: 900, taxBps: 500, descKn: 'ಅಡುಗೆ ಎಣ್ಣೆ ಮತ್ತು ಮನೆಯ ರುಚಿಯ ಮಸಾಲೆಗಳು.' },
  { slug: 'snacks-namkeen', name: 'Snacks & Namkeen', nameKn: 'ತಿಂಡಿ ಮತ್ತು ಖಾರ', commissionBps: 1200, taxBps: 1200, descKn: 'ಉತ್ತರ ಕರ್ನಾಟಕದ ರುಚಿಯ ತಿಂಡಿಗಳು.' },
  { slug: 'bakery', name: 'Bakery', nameKn: 'ಬೇಕರಿ', commissionBps: 1200, taxBps: 500, descKn: 'ಪ್ರತಿದಿನ ತಯಾರಾದ ಬೇಕರಿ ಉತ್ಪನ್ನಗಳು.' },
  { slug: 'beverages', name: 'Beverages', nameKn: 'ಪಾನೀಯಗಳು', commissionBps: 1100, taxBps: 1800, descKn: 'ಕಾಫಿ, ಚಹಾ ಮತ್ತು ತಂಪು ಪಾನೀಯಗಳು.' },
  { slug: 'household', name: 'Household Essentials', nameKn: 'ಮನೆಬಳಕೆ ವಸ್ತುಗಳು', commissionBps: 1300, taxBps: 1800, descKn: 'ಮನೆ ಸ್ವಚ್ಛತೆ ಮತ್ತು ದಿನನಿತ್ಯದ ಬಳಕೆಯ ವಸ್ತುಗಳು.' },
  { slug: 'personal-care', name: 'Personal Care', nameKn: 'ವೈಯಕ್ತಿಕ ಆರೈಕೆ', commissionBps: 1300, taxBps: 1800, descKn: 'ಸ್ನಾನ, ಕೂದಲು ಮತ್ತು ಹಲ್ಲಿನ ಆರೈಕೆ.' },
  { slug: 'baby-care', name: 'Baby Care', nameKn: 'ಮಗುವಿನ ಆರೈಕೆ', commissionBps: 1200, taxBps: 1200, descKn: 'ಮಗುವಿನ ಸೂಕ್ಷ್ಮ ಚರ್ಮಕ್ಕೆ ಸೂಕ್ತವಾದ ಉತ್ಪನ್ನಗಳು.' },
  { slug: 'stationery', name: 'Stationery', nameKn: 'ಲೇಖನ ಸಾಮಗ್ರಿ', commissionBps: 1000, taxBps: 1200, descKn: 'ಶಾಲೆ ಮತ್ತು ಕಚೇರಿಗೆ ಬೇಕಾದ ಲೇಖನ ಸಾಮಗ್ರಿ.' },
  { slug: 'electronics-accessories', name: 'Electronics Accessories', nameKn: 'ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಪರಿಕರಗಳು', commissionBps: 1500, taxBps: 1800, descKn: 'ಚಾರ್ಜರ್, ಕೇಬಲ್ ಮತ್ತು ಬಲ್ಬ್‌ಗಳು.' },
  { slug: 'pharmacy-otc', name: 'Pharmacy (OTC)', nameKn: 'ಔಷಧಾಲಯ (ಓಟಿಸಿ)', commissionBps: 1000, taxBps: 1200, descKn: 'ವೈದ್ಯರ ಚೀಟಿ ಇಲ್ಲದೆ ಸಿಗುವ ಆರೋಗ್ಯ ಉತ್ಪನ್ನಗಳು.' },
  { slug: 'festive-pooja', name: 'Festive & Pooja', nameKn: 'ಹಬ್ಬ ಮತ್ತು ಪೂಜಾ ಸಾಮಗ್ರಿ', commissionBps: 1000, taxBps: 500, descKn: 'ಹಬ್ಬ ಮತ್ತು ದಿನನಿತ್ಯದ ಪೂಜೆಗೆ ಬೇಕಾದ ಸಾಮಗ್ರಿ.' },
];

const BRANDS: Array<{ slug: string; name: string; isLocal: boolean }> = [
  // Local Gadag-district producers
  { slug: 'gadag-girmit-mix', name: 'Gadag Girmit Mix', isLocal: true },
  { slug: 'lakshmeshwar-khova', name: 'Lakshmeshwar Khova', isLocal: true },
  { slug: 'betageri-handloom', name: 'Betageri Handloom', isLocal: true },
  { slug: 'nargund-gaana-oil', name: 'Nargund Gaana Oil', isLocal: true },
  { slug: 'ron-jowar-mills', name: 'Ron Jowar Mills', isLocal: true },
  { slug: 'hombal-farm-dairy', name: 'Hombal Farm Dairy', isLocal: true },
  { slug: 'mundargi-forest-honey', name: 'Mundargi Forest Honey', isLocal: true },
  { slug: 'gadag-bakes', name: 'Gadag Bakes', isLocal: true },
  // Regional / house brands
  { slug: 'santhe-daily', name: 'SANTHE Daily', isLocal: false },
  { slug: 'kaveri-mills', name: 'Kaveri Mills', isLocal: false },
  { slug: 'tungabhadra-rice', name: 'Tungabhadra Rice', isLocal: false },
  { slug: 'sahyadri-spices', name: 'Sahyadri Spices', isLocal: false },
  { slug: 'malnad-coffee-works', name: 'Malnad Coffee Works', isLocal: false },
  { slug: 'swacch-home', name: 'Swacch Home', isLocal: false },
  { slug: 'kesari-care', name: 'Kesari Care', isLocal: false },
  { slug: 'little-lotus', name: 'Little Lotus', isLocal: false },
  { slug: 'vidya-stationers', name: 'Vidya Stationers', isLocal: false },
  { slug: 'voltedge', name: 'VoltEdge', isLocal: false },
];

/** [label, unit, unitValue, MRP ₹, selling ₹] */
type V = [string, UnitOfMeasure, number, number, number];
interface ProductSeed {
  slug: string;
  name: string;
  kn: string;
  cat: string;
  brand?: string;
  kw: string;
  tags?: string[];
  local?: boolean;
  fest?: boolean;
  d: string;
  v: V[];
}

const G = 'GRAM' as const;
const KG = 'KILOGRAM' as const;
const ML = 'MILLILITRE' as const;
const L = 'LITRE' as const;
const PC = 'PIECE' as const;
const PK = 'PACK' as const;
const DZ = 'DOZEN' as const;

const PRODUCTS: ProductSeed[] = [
  // ── Fresh vegetables ──
  { slug: 'tomato-local', name: 'Tomato (Local)', kn: 'ಟೊಮೆಟೊ (ಸ್ಥಳೀಯ)', cat: 'fresh-vegetables', kw: 'tomato tamata tamatar tometo ಟೊಮೆಟೊ ಟೊಮ್ಯಾಟೊ', tags: ['vegetable', 'daily'], d: 'Firm, ripe country tomatoes from Gadag taluk farms.', v: [['500 g', G, 500, 20, 16], ['1 kg', KG, 1, 38, 30]] },
  { slug: 'onion', name: 'Onion', kn: 'ಈರುಳ್ಳಿ', cat: 'fresh-vegetables', kw: 'onion eerulli ullagadde ulli neerulli pyaz kanda ಈರುಳ್ಳಿ ನೀರುಳ್ಳಿ', tags: ['vegetable', 'daily'], d: 'Medium red onions, cleaned and sorted.', v: [['1 kg', KG, 1, 45, 38], ['2 kg', KG, 2, 88, 72]] },
  { slug: 'potato', name: 'Potato', kn: 'ಆಲೂಗಡ್ಡೆ', cat: 'fresh-vegetables', kw: 'potato aloo alugadde batata ಆಲೂಗಡ್ಡೆ', tags: ['vegetable', 'daily'], d: 'All-purpose potatoes for palya, sambar and bajji.', v: [['1 kg', KG, 1, 40, 34]] },
  { slug: 'green-chilli', name: 'Green Chilli', kn: 'ಹಸಿ ಮೆಣಸಿನಕಾಯಿ', cat: 'fresh-vegetables', kw: 'green chilli hasi menasinakai menasu mirchi ಮೆಣಸಿನಕಾಯಿ', tags: ['vegetable'], d: 'Spicy local green chillies.', v: [['100 g', G, 100, 12, 10], ['250 g', G, 250, 28, 22]] },
  { slug: 'coriander-leaves', name: 'Coriander Leaves', kn: 'ಕೊತ್ತಂಬರಿ ಸೊಪ್ಪು', cat: 'fresh-vegetables', kw: 'coriander kothambari soppu kottambari dhaniya cilantro ಕೊತ್ತಂಬರಿ', tags: ['leafy'], d: 'Fresh bunch of coriander, roots trimmed.', v: [['1 bunch', PC, 1, 15, 10]] },
  { slug: 'brinjal', name: 'Brinjal (Purple)', kn: 'ಬದನೆಕಾಯಿ', cat: 'fresh-vegetables', kw: 'brinjal badanekai baingan eggplant ennegai ಬದನೆಕಾಯಿ', tags: ['vegetable'], d: 'Tender purple brinjals – perfect for ennegai.', v: [['500 g', G, 500, 30, 24]] },
  { slug: 'ladies-finger', name: "Lady's Finger (Bhindi)", kn: 'ಬೆಂಡೆಕಾಯಿ', cat: 'fresh-vegetables', kw: 'ladies finger bendekai bhindi okra ಬೆಂಡೆಕಾಯಿ', tags: ['vegetable'], d: 'Young, tender okra.', v: [['500 g', G, 500, 30, 26]] },
  { slug: 'methi-leaves', name: 'Methi Leaves', kn: 'ಮೆಂತ್ಯ ಸೊಪ್ಪು', cat: 'fresh-vegetables', kw: 'methi menthya soppu fenugreek leaves ಮೆಂತ್ಯ', tags: ['leafy'], d: 'Fresh fenugreek leaves for palya and rotti.', v: [['1 bunch', PC, 1, 15, 12]] },
  { slug: 'drumstick', name: 'Drumstick', kn: 'ನುಗ್ಗೆಕಾಯಿ', cat: 'fresh-vegetables', kw: 'drumstick nuggekai moringa sahjan ನುಗ್ಗೆಕಾಯಿ', tags: ['vegetable'], d: 'Fleshy drumsticks for sambar.', v: [['250 g', G, 250, 30, 25]] },
  { slug: 'carrot', name: 'Carrot', kn: 'ಗಜ್ಜರಿ', cat: 'fresh-vegetables', kw: 'carrot gajjari gajar ಕ್ಯಾರೆಟ್ ಗಜ್ಜರಿ', tags: ['vegetable'], d: 'Sweet, crunchy carrots.', v: [['500 g', G, 500, 35, 30]] },
  { slug: 'lemon', name: 'Lemon', kn: 'ನಿಂಬೆಹಣ್ಣು', cat: 'fresh-vegetables', kw: 'lemon nimbe hannu limbe nimbu lime ನಿಂಬೆ', tags: ['vegetable'], d: 'Juicy lemons, pack of four.', v: [['4 pcs', PC, 4, 24, 20]] },
  { slug: 'cucumber', name: 'Cucumber', kn: 'ಸೌತೆಕಾಯಿ', cat: 'fresh-vegetables', kw: 'cucumber southekai kheera ಸೌತೆಕಾಯಿ', tags: ['vegetable'], d: 'Cool green cucumbers for salads and kosambari.', v: [['500 g', G, 500, 25, 20]] },
  // ── Fresh fruits ──
  { slug: 'yelakki-banana', name: 'Yelakki Banana', kn: 'ಏಲಕ್ಕಿ ಬಾಳೆಹಣ್ಣು', cat: 'fresh-fruits', kw: 'banana yelakki elakki bale hannu kela ಬಾಳೆಹಣ್ಣು', tags: ['fruit'], d: 'Small, fragrant yelakki bananas.', v: [['500 g', G, 500, 45, 40], ['1 kg', KG, 1, 88, 78]] },
  { slug: 'shimla-apple', name: 'Shimla Apple', kn: 'ಸೇಬು', cat: 'fresh-fruits', kw: 'apple sebu seb ಸೇಬು', tags: ['fruit'], d: 'Crisp red apples, about 600 g for four.', v: [['4 pcs', PC, 4, 160, 140]] },
  { slug: 'pomegranate-bhagwa', name: 'Pomegranate (Bhagwa)', kn: 'ದಾಳಿಂಬೆ (ಭಗವಾ)', cat: 'fresh-fruits', kw: 'pomegranate dalimbe anar ದಾಳಿಂಬೆ', tags: ['fruit'], local: true, d: 'Deep-red Bhagwa pomegranates grown in Gadag and Koppal orchards.', v: [['500 g', G, 500, 90, 80], ['1 kg', KG, 1, 175, 155]] },
  { slug: 'sapota', name: 'Sapota (Chikku)', kn: 'ಸಪೋಟ', cat: 'fresh-fruits', kw: 'sapota chikku chikoo ಸಪೋಟ ಚಿಕ್ಕು', tags: ['fruit'], d: 'Sweet, ready-to-eat sapota.', v: [['500 g', G, 500, 45, 40]] },
  { slug: 'guava', name: 'Guava', kn: 'ಪೇರಲ ಹಣ್ಣು', cat: 'fresh-fruits', kw: 'guava perala seebe hannu amrood ಪೇರಲ ಸೀಬೆ', tags: ['fruit'], d: 'Firm local guavas.', v: [['500 g', G, 500, 40, 35]] },
  { slug: 'watermelon', name: 'Watermelon', kn: 'ಕಲ್ಲಂಗಡಿ ಹಣ್ಣು', cat: 'fresh-fruits', kw: 'watermelon kallangadi tarbooz ಕಲ್ಲಂಗಡಿ', tags: ['fruit', 'summer'], d: 'One whole watermelon, roughly 2.5 kg.', v: [['1 pc', PC, 1, 70, 60]] },
  { slug: 'tender-coconut', name: 'Tender Coconut', kn: 'ಎಳನೀರು', cat: 'fresh-fruits', kw: 'tender coconut elaneeru ele neeru ಎಳನೀರು', tags: ['fruit', 'summer'], d: 'Fresh tender coconut, opened on request.', v: [['1 pc', PC, 1, 55, 50]] },
  // ── Dairy & breakfast ──
  { slug: 'toned-milk', name: 'Toned Milk', kn: 'ಟೋನ್ಡ್ ಹಾಲು', cat: 'dairy-breakfast', brand: 'hombal-farm-dairy', kw: 'milk haalu hal doodh ಹಾಲು', tags: ['dairy', 'daily'], d: 'Pasteurised toned milk from Hombal dairy farmers, collected every morning.', v: [['500 ml', ML, 500, 27, 27], ['1 L', L, 1, 52, 52]] },
  { slug: 'fresh-curd', name: 'Fresh Curd', kn: 'ಮೊಸರು', cat: 'dairy-breakfast', brand: 'hombal-farm-dairy', kw: 'curd mosaru dahi yogurt ಮೊಸರು', tags: ['dairy', 'daily'], d: 'Thick set curd made from toned milk.', v: [['500 g', G, 500, 35, 33], ['1 kg', KG, 1, 66, 62]] },
  { slug: 'masala-majjige', name: 'Spiced Buttermilk (Majjige)', kn: 'ಮಸಾಲಾ ಮಜ್ಜಿಗೆ', cat: 'dairy-breakfast', brand: 'hombal-farm-dairy', kw: 'buttermilk majjige chaas ಮಜ್ಜಿಗೆ', tags: ['dairy', 'summer'], d: 'Buttermilk with ginger, chilli and curry leaves.', v: [['200 ml', ML, 200, 15, 15], ['500 ml', ML, 500, 30, 28]] },
  { slug: 'cow-ghee', name: 'Cow Ghee', kn: 'ಹಸುವಿನ ತುಪ್ಪ', cat: 'dairy-breakfast', brand: 'hombal-farm-dairy', kw: 'ghee tuppa thuppa ತುಪ್ಪ', tags: ['dairy'], fest: true, d: 'Slow-cooked cow ghee with a grainy texture.', v: [['500 ml', ML, 500, 340, 315], ['1 L', L, 1, 660, 620]] },
  { slug: 'malai-paneer', name: 'Malai Paneer', kn: 'ಮಲಾಯಿ ಪನೀರ್', cat: 'dairy-breakfast', brand: 'santhe-daily', kw: 'paneer cottage cheese ಪನೀರ್', tags: ['dairy'], d: 'Soft fresh paneer, vacuum packed.', v: [['200 g', G, 200, 95, 88]] },
  { slug: 'table-butter', name: 'Table Butter', kn: 'ಬೆಣ್ಣೆ', cat: 'dairy-breakfast', brand: 'santhe-daily', kw: 'butter benne makhan ಬೆಣ್ಣೆ', tags: ['dairy'], d: 'Salted table butter.', v: [['100 g', G, 100, 58, 56], ['500 g', G, 500, 275, 265]] },
  { slug: 'farm-eggs', name: 'Farm Eggs', kn: 'ಮೊಟ್ಟೆ', cat: 'dairy-breakfast', kw: 'eggs motte anda ಮೊಟ್ಟೆ', tags: ['daily'], d: 'Fresh white eggs from nearby poultry farms.', v: [['6 pcs', PC, 6, 48, 42], ['12 pcs', DZ, 1, 92, 82]] },
  { slug: 'fresh-khova', name: 'Fresh Khova', kn: 'ಖೋವಾ', cat: 'dairy-breakfast', brand: 'lakshmeshwar-khova', kw: 'khova khoya mawa ಖೋವಾ', tags: ['dairy', 'sweets'], local: true, fest: true, d: 'Hand-stirred khova from Lakshmeshwar, the base for peda and kunda.', v: [['250 g', G, 250, 120, 110]] },
  { slug: 'forest-honey', name: 'Forest Honey', kn: 'ಕಾಡು ಜೇನುತುಪ್ಪ', cat: 'dairy-breakfast', brand: 'mundargi-forest-honey', kw: 'honey jenu tuppa jenutuppa madhu ಜೇನು', tags: ['breakfast'], local: true, d: 'Raw multi-flora honey collected around the Kappatagudda hills near Mundargi.', v: [['250 g', G, 250, 180, 160], ['500 g', G, 500, 340, 299]] },
  { slug: 'avalakki-poha', name: 'Thick Poha (Avalakki)', kn: 'ದಪ್ಪ ಅವಲಕ್ಕಿ', cat: 'dairy-breakfast', brand: 'kaveri-mills', kw: 'poha avalakki beaten rice chuda ಅವಲಕ್ಕಿ', tags: ['breakfast'], d: 'Thick poha for avalakki oggarane and chuda.', v: [['500 g', G, 500, 45, 40], ['1 kg', KG, 1, 85, 76]] },
  { slug: 'bombay-rava', name: 'Bombay Rava', kn: 'ಬಾಂಬೆ ರವೆ', cat: 'dairy-breakfast', brand: 'kaveri-mills', kw: 'rava sooji semolina upma uppittu ರವೆ', tags: ['breakfast'], d: 'Fine semolina for uppittu and kesari bath.', v: [['500 g', G, 500, 38, 34], ['1 kg', KG, 1, 72, 64]] },
  { slug: 'jolada-rotti', name: 'Jolada Rotti (10 pcs)', kn: 'ಜೋಳದ ರೊಟ್ಟಿ (10)', cat: 'dairy-breakfast', brand: 'ron-jowar-mills', kw: 'jolada rotti jowar roti bhakri khadak rotti ಜೋಳದ ರೊಟ್ಟಿ', tags: ['north karnataka'], local: true, d: 'Thin, crisp jowar rottis patted by hand in Ron – the North Karnataka staple.', v: [['10 pcs', PK, 10, 80, 70]] },
  // ── Staples ──
  { slug: 'sona-masoori-rice', name: 'Sona Masoori Rice', kn: 'ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ', cat: 'rice-grains', brand: 'tungabhadra-rice', kw: 'rice akki sona masuri masoori ಅಕ್ಕಿ', tags: ['rice'], d: 'Aged Sona Masoori from the Tungabhadra command area.', v: [['5 kg', KG, 5, 425, 375], ['10 kg', KG, 10, 820, 730]] },
  { slug: 'idli-rice', name: 'Idli Rice', kn: 'ಇಡ್ಲಿ ಅಕ್ಕಿ', cat: 'rice-grains', brand: 'tungabhadra-rice', kw: 'idli rice idli akki ಇಡ್ಲಿ ಅಕ್ಕಿ', tags: ['rice'], d: 'Parboiled rice for soft idlis and dosas.', v: [['1 kg', KG, 1, 58, 52]] },
  { slug: 'bili-jola', name: 'Jowar (Bili Jola)', kn: 'ಬಿಳಿ ಜೋಳ', cat: 'rice-grains', brand: 'ron-jowar-mills', kw: 'jowar jola bili jola sorghum jonna ಜೋಳ', tags: ['millet', 'north karnataka'], local: true, d: 'White maldandi jowar from Ron taluk.', v: [['1 kg', KG, 1, 60, 52], ['5 kg', KG, 5, 290, 250]] },
  { slug: 'sajje', name: 'Bajra (Sajje)', kn: 'ಸಜ್ಜೆ', cat: 'rice-grains', brand: 'ron-jowar-mills', kw: 'bajra sajje pearl millet ಸಜ್ಜೆ', tags: ['millet'], local: true, d: 'Cleaned pearl millet for sajje rotti.', v: [['1 kg', KG, 1, 55, 48]] },
  { slug: 'ragi', name: 'Ragi', kn: 'ರಾಗಿ', cat: 'rice-grains', brand: 'kaveri-mills', kw: 'ragi finger millet nachni ರಾಗಿ', tags: ['millet'], d: 'Whole ragi, stone-cleaned.', v: [['1 kg', KG, 1, 62, 55]] },
  { slug: 'whole-wheat-atta', name: 'Whole Wheat Atta', kn: 'ಗೋಧಿ ಹಿಟ್ಟು', cat: 'atta-flours', brand: 'kaveri-mills', kw: 'atta wheat flour godhi hittu chapati ಗೋಧಿ ಹಿಟ್ಟು', tags: ['flour'], d: 'Chakki-ground whole wheat atta.', v: [['5 kg', KG, 5, 265, 235], ['10 kg', KG, 10, 515, 455]] },
  { slug: 'jolada-hittu', name: 'Jowar Flour (Jolada Hittu)', kn: 'ಜೋಳದ ಹಿಟ್ಟು', cat: 'atta-flours', brand: 'ron-jowar-mills', kw: 'jowar flour jolada hittu jowar atta ಜೋಳದ ಹಿಟ್ಟು', tags: ['flour', 'north karnataka'], local: true, d: 'Freshly milled jowar flour for rotti.', v: [['1 kg', KG, 1, 70, 62]] },
  { slug: 'besan', name: 'Besan (Kadale Hittu)', kn: 'ಕಡಲೆ ಹಿಟ್ಟು', cat: 'atta-flours', brand: 'kaveri-mills', kw: 'besan kadale hittu gram flour ಕಡಲೆ ಹಿಟ್ಟು', tags: ['flour'], d: 'Fine gram flour for bajji and mirchi bhaji.', v: [['500 g', G, 500, 60, 52], ['1 kg', KG, 1, 115, 100]] },
  { slug: 'toor-dal', name: 'Toor Dal', kn: 'ತೊಗರಿ ಬೇಳೆ', cat: 'dals-pulses', brand: 'santhe-daily', kw: 'toor dal togari bele arhar tuvar ತೊಗರಿ ಬೇಳೆ', tags: ['dal'], d: 'Unpolished toor dal from North Karnataka.', v: [['500 g', G, 500, 90, 82], ['1 kg', KG, 1, 175, 158]] },
  { slug: 'moong-dal', name: 'Moong Dal', kn: 'ಹೆಸರು ಬೇಳೆ', cat: 'dals-pulses', brand: 'santhe-daily', kw: 'moong dal hesaru bele ಹೆಸರು ಬೇಳೆ', tags: ['dal'], d: 'Split yellow moong dal.', v: [['500 g', G, 500, 75, 68]] },
  { slug: 'chana-dal', name: 'Chana Dal', kn: 'ಕಡಲೆ ಬೇಳೆ', cat: 'dals-pulses', brand: 'santhe-daily', kw: 'chana dal kadale bele ಕಡಲೆ ಬೇಳೆ', tags: ['dal'], d: 'Bold chana dal for holige and vade.', v: [['1 kg', KG, 1, 110, 96]] },
  { slug: 'urad-dal', name: 'Urad Dal', kn: 'ಉದ್ದಿನ ಬೇಳೆ', cat: 'dals-pulses', brand: 'santhe-daily', kw: 'urad dal uddina bele ಉದ್ದಿನ ಬೇಳೆ', tags: ['dal'], d: 'White split urad dal for idli and dosa batter.', v: [['500 g', G, 500, 80, 72]] },
  { slug: 'sugar', name: 'Sugar', kn: 'ಸಕ್ಕರೆ', cat: 'staples', brand: 'santhe-daily', kw: 'sugar sakkare cheeni ಸಕ್ಕರೆ', tags: ['daily'], d: 'Refined sulphur-free sugar.', v: [['1 kg', KG, 1, 50, 46], ['5 kg', KG, 5, 245, 225]] },
  { slug: 'jaggery', name: 'Jaggery (Bella)', kn: 'ಬೆಲ್ಲ', cat: 'staples', kw: 'jaggery bella gud ಬೆಲ್ಲ', tags: ['sweetener'], fest: true, d: 'Chemical-free cane jaggery blocks.', v: [['1 kg', KG, 1, 70, 62]] },
  { slug: 'iodised-salt', name: 'Iodised Salt', kn: 'ಅಯೋಡಿನ್ ಉಪ್ಪು', cat: 'staples', brand: 'santhe-daily', kw: 'salt uppu namak ಉಪ್ಪು', tags: ['daily'], d: 'Free-flowing iodised salt.', v: [['1 kg', KG, 1, 28, 26]] },
  // ── Oils & masalas ──
  { slug: 'groundnut-oil-cold-pressed', name: 'Cold-pressed Groundnut Oil', kn: 'ಗಾಣದ ಶೇಂಗಾ ಎಣ್ಣೆ', cat: 'oils-masalas', brand: 'nargund-gaana-oil', kw: 'groundnut oil shenga enne kadlekai enne gana gaana peanut oil ಶೇಂಗಾ ಎಣ್ಣೆ', tags: ['oil'], local: true, d: 'Wood-pressed (gaana) groundnut oil from Nargund – unrefined and aromatic.', v: [['1 L', L, 1, 260, 235], ['5 L', L, 5, 1250, 1120]] },
  { slug: 'safflower-oil', name: 'Safflower Oil (Kusube)', kn: 'ಕುಸುಬೆ ಎಣ್ಣೆ', cat: 'oils-masalas', brand: 'nargund-gaana-oil', kw: 'safflower oil kusube enne kardi ಕುಸುಬೆ', tags: ['oil'], local: true, d: 'Cold-pressed safflower oil, a North Karnataka favourite.', v: [['1 L', L, 1, 240, 220]] },
  { slug: 'sunflower-oil', name: 'Sunflower Oil', kn: 'ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ', cat: 'oils-masalas', brand: 'santhe-daily', kw: 'sunflower oil suryakanti enne refined ಸೂರ್ಯಕಾಂತಿ', tags: ['oil'], d: 'Refined sunflower oil.', v: [['1 L', L, 1, 165, 145]] },
  { slug: 'byadgi-chilli-powder', name: 'Byadgi Chilli Powder', kn: 'ಬ್ಯಾಡಗಿ ಮೆಣಸಿನ ಪುಡಿ', cat: 'oils-masalas', brand: 'sahyadri-spices', kw: 'chilli powder byadgi menasina pudi kharada pudi mirchi ಖಾರದ ಪುಡಿ', tags: ['masala'], local: true, d: 'Deep-red, mildly hot Byadgi chilli powder.', v: [['200 g', G, 200, 85, 76], ['500 g', G, 500, 205, 185]] },
  { slug: 'turmeric-powder', name: 'Turmeric Powder', kn: 'ಅರಿಶಿಣ ಪುಡಿ', cat: 'oils-masalas', brand: 'sahyadri-spices', kw: 'turmeric arishina haldi ಅರಿಶಿಣ', tags: ['masala'], d: 'High-curcumin turmeric powder.', v: [['200 g', G, 200, 55, 48]] },
  { slug: 'coriander-powder', name: 'Coriander Powder', kn: 'ಕೊತ್ತಂಬರಿ ಪುಡಿ', cat: 'oils-masalas', brand: 'sahyadri-spices', kw: 'coriander powder dhaniya kothambari pudi ಧನಿಯಾ', tags: ['masala'], d: 'Freshly ground coriander seed powder.', v: [['200 g', G, 200, 50, 44]] },
  { slug: 'sambar-powder', name: 'Sambar Powder', kn: 'ಸಾಂಬಾರ್ ಪುಡಿ', cat: 'oils-masalas', brand: 'sahyadri-spices', kw: 'sambar powder saaru pudi ಸಾಂಬಾರ್', tags: ['masala'], d: 'Home-style sambar powder.', v: [['100 g', G, 100, 48, 42]] },
  { slug: 'shenga-chutney-pudi', name: 'Shenga Chutney Pudi', kn: 'ಶೇಂಗಾ ಚಟ್ನಿ ಪುಡಿ', cat: 'oils-masalas', brand: 'gadag-girmit-mix', kw: 'shenga chutney pudi groundnut chutney powder ಶೇಂಗಾ ಚಟ್ನಿ', tags: ['north karnataka'], local: true, d: 'Gadag-style dry groundnut chutney – eat with jolada rotti and curd.', v: [['200 g', G, 200, 70, 62]] },
  { slug: 'jeera', name: 'Cumin (Jeerige)', kn: 'ಜೀರಿಗೆ', cat: 'oils-masalas', kw: 'jeera jeerige cumin ಜೀರಿಗೆ', tags: ['masala'], d: 'Whole cumin seeds.', v: [['100 g', G, 100, 55, 48]] },
  // ── Snacks & namkeen ──
  { slug: 'girmit-mix', name: 'Girmit Mix (Ready-to-mix)', kn: 'ಗಿರ್ಮಿಟ್ ಮಿಕ್ಸ್', cat: 'snacks-namkeen', brand: 'gadag-girmit-mix', kw: 'girmit mandakki churumuri puffed rice snack ಗಿರ್ಮಿಟ್', tags: ['north karnataka'], local: true, d: 'Gadag’s favourite evening snack – mandakki with masala, just add onion, tomato and lemon.', v: [['250 g', G, 250, 60, 55]] },
  { slug: 'mandakki', name: 'Puffed Rice (Mandakki)', kn: 'ಮಂಡಕ್ಕಿ', cat: 'snacks-namkeen', brand: 'gadag-girmit-mix', kw: 'mandakki kurmura murmura puffed rice churumuri ಮಂಡಕ್ಕಿ ಚುರುಮುರಿ', tags: ['north karnataka'], local: true, d: 'Crisp Davangere-style puffed rice made in Gadag.', v: [['500 g', G, 500, 40, 35]] },
  { slug: 'khara-mixture', name: 'Khara Mixture', kn: 'ಖಾರ ಮಿಕ್ಸ್ಚರ್', cat: 'snacks-namkeen', brand: 'santhe-daily', kw: 'mixture namkeen khara ಮಿಕ್ಸ್ಚರ್', tags: ['snack'], d: 'Spicy mixture with sev, peanuts and curry leaves.', v: [['200 g', G, 200, 55, 48]] },
  { slug: 'rice-chakli', name: 'Rice Chakli', kn: 'ಚಕ್ಕುಲಿ', cat: 'snacks-namkeen', brand: 'gadag-bakes', kw: 'chakli chakkuli murukku ಚಕ್ಕುಲಿ', tags: ['snack'], local: true, fest: true, d: 'Crunchy rice chakkuli fried in groundnut oil.', v: [['200 g', G, 200, 70, 62]] },
  { slug: 'kodubale', name: 'Kodubale', kn: 'ಕೋಡುಬಳೆ', cat: 'snacks-namkeen', brand: 'gadag-bakes', kw: 'kodubale ring murukku ಕೋಡುಬಳೆ', tags: ['snack'], local: true, d: 'Spicy ring-shaped kodubale.', v: [['200 g', G, 200, 75, 66]] },
  { slug: 'banana-chips', name: 'Banana Chips', kn: 'ಬಾಳೆಕಾಯಿ ಚಿಪ್ಸ್', cat: 'snacks-namkeen', brand: 'santhe-daily', kw: 'banana chips balekai chips ಚಿಪ್ಸ್', tags: ['snack'], d: 'Thin salted banana chips.', v: [['150 g', G, 150, 60, 52]] },
  { slug: 'hurigadale', name: 'Roasted Chana (Hurigadale)', kn: 'ಹುರಿಗಡಲೆ', cat: 'snacks-namkeen', kw: 'roasted chana hurigadale putani roasted gram ಹುರಿಗಡಲೆ', tags: ['snack'], d: 'Roasted split gram for chutney and snacking.', v: [['250 g', G, 250, 45, 40]] },
  { slug: 'khova-peda', name: 'Khova Peda', kn: 'ಖೋವಾ ಪೇಡಾ', cat: 'snacks-namkeen', brand: 'lakshmeshwar-khova', kw: 'peda pedha khova sweet dharwad ಪೇಡಾ ಸಿಹಿ', tags: ['sweets'], local: true, fest: true, d: 'Caramelised khova peda made the Dharwad way in Lakshmeshwar.', v: [['250 g', G, 250, 130, 120], ['500 g', G, 500, 255, 235]] },
  { slug: 'shenga-holige', name: 'Shenga Holige (4 pcs)', kn: 'ಶೇಂಗಾ ಹೋಳಿಗೆ (4)', cat: 'snacks-namkeen', brand: 'gadag-bakes', kw: 'holige obbattu poli shenga groundnut ಹೋಳಿಗೆ ಒಬ್ಬಟ್ಟು', tags: ['sweets'], local: true, fest: true, d: 'Groundnut-jaggery holige, a festival must in North Karnataka.', v: [['4 pcs', PK, 4, 120, 110]] },
  // ── Bakery ──
  { slug: 'sandwich-bread', name: 'Sandwich Bread', kn: 'ಸ್ಯಾಂಡ್‌ವಿಚ್ ಬ್ರೆಡ್', cat: 'bakery', brand: 'gadag-bakes', kw: 'bread white bread pav ಬ್ರೆಡ್', tags: ['bakery', 'daily'], d: 'Soft white sandwich bread baked every morning.', v: [['400 g', G, 400, 45, 42]] },
  { slug: 'brown-bread', name: 'Brown Bread', kn: 'ಬ್ರೌನ್ ಬ್ರೆಡ್', cat: 'bakery', brand: 'gadag-bakes', kw: 'brown bread wheat bread ಬ್ರೆಡ್', tags: ['bakery'], d: 'Whole wheat brown bread.', v: [['400 g', G, 400, 55, 50]] },
  { slug: 'milk-rusk', name: 'Milk Rusk', kn: 'ಮಿಲ್ಕ್ ರಸ್ಕ್', cat: 'bakery', brand: 'gadag-bakes', kw: 'rusk toast ರಸ್ಕ್', tags: ['bakery'], d: 'Twice-baked milk rusk for chai time.', v: [['300 g', G, 300, 60, 52]] },
  { slug: 'nankhatai', name: 'Nankhatai', kn: 'ನಾನ್‌ಖಟಾಯಿ', cat: 'bakery', brand: 'gadag-bakes', kw: 'nankhatai biscuit cookies ಬಿಸ್ಕತ್', tags: ['bakery'], d: 'Ghee nankhatai with cardamom.', v: [['200 g', G, 200, 80, 72]] },
  { slug: 'plum-cake', name: 'Plum Cake', kn: 'ಪ್ಲಮ್ ಕೇಕ್', cat: 'bakery', brand: 'gadag-bakes', kw: 'plum cake fruit cake ಕೇಕ್', tags: ['bakery'], fest: true, d: 'Rich fruit cake with raisins and tutti-frutti.', v: [['300 g', G, 300, 150, 135]] },
  // ── Beverages ──
  { slug: 'filter-coffee-powder', name: 'Filter Coffee Powder (80:20)', kn: 'ಫಿಲ್ಟರ್ ಕಾಫಿ ಪುಡಿ', cat: 'beverages', brand: 'malnad-coffee-works', kw: 'coffee kaapi filter coffee chicory ಕಾಫಿ', tags: ['coffee'], d: 'Peaberry and plantation A blend with 20% chicory.', v: [['200 g', G, 200, 140, 125], ['500 g', G, 500, 335, 299]] },
  { slug: 'ctc-tea', name: 'CTC Tea', kn: 'ಚಹಾ ಪುಡಿ', cat: 'beverages', brand: 'santhe-daily', kw: 'tea chaha chai pudi ಚಹಾ', tags: ['tea'], d: 'Strong Assam CTC for kadak chai.', v: [['250 g', G, 250, 135, 120], ['500 g', G, 500, 260, 235]] },
  { slug: 'mango-drink', name: 'Mango Drink', kn: 'ಮಾವಿನ ಪಾನೀಯ', cat: 'beverages', brand: 'santhe-daily', kw: 'mango drink juice maavu ಮಾವು', tags: ['cold drink'], d: 'Alphonso and totapuri mango drink.', v: [['600 ml', ML, 600, 40, 36]] },
  { slug: 'drinking-water', name: 'Packaged Drinking Water', kn: 'ಕುಡಿಯುವ ನೀರು', cat: 'beverages', brand: 'santhe-daily', kw: 'water neeru bottle ನೀರು', tags: ['water'], d: 'BIS-certified packaged drinking water.', v: [['1 L', L, 1, 20, 20], ['5 L', L, 5, 70, 65]] },
  { slug: 'masala-soda', name: 'Masala Soda', kn: 'ಮಸಾಲಾ ಸೋಡಾ', cat: 'beverages', brand: 'santhe-daily', kw: 'soda masala soda goli soda ಸೋಡಾ', tags: ['cold drink'], d: 'Fizzy jeera masala soda.', v: [['250 ml', ML, 250, 20, 20]] },
  // ── Household ──
  { slug: 'dishwash-bar', name: 'Dishwash Bar (3 × 200 g)', kn: 'ಪಾತ್ರೆ ತೊಳೆಯುವ ಸೋಪು', cat: 'household', brand: 'swacch-home', kw: 'dishwash bar soap patre sopu vessel ಪಾತ್ರೆ', tags: ['cleaning'], d: 'Lemon dishwash bars, pack of three.', v: [['3 × 200 g', PK, 3, 60, 55]] },
  { slug: 'detergent-powder', name: 'Detergent Powder', kn: 'ಬಟ್ಟೆ ಒಗೆಯುವ ಪುಡಿ', cat: 'household', brand: 'swacch-home', kw: 'detergent washing powder surf ಸೋಪಿನ ಪುಡಿ', tags: ['cleaning'], d: 'Low-foam detergent for hand and machine wash.', v: [['1 kg', KG, 1, 120, 105]] },
  { slug: 'floor-cleaner-neem', name: 'Floor Cleaner (Neem)', kn: 'ನೆಲ ಒರೆಸುವ ದ್ರಾವಣ (ಬೇವು)', cat: 'household', brand: 'swacch-home', kw: 'floor cleaner phenyl neem ಫಿನಾಯಿಲ್', tags: ['cleaning'], d: 'Neem-based floor cleaner.', v: [['1 L', L, 1, 190, 165]] },
  { slug: 'grass-broom', name: 'Grass Broom', kn: 'ಹುಲ್ಲಿನ ಪೊರಕೆ', cat: 'household', kw: 'broom poraku kasabarige jhadu ಪೊರಕೆ', tags: ['cleaning'], d: 'Soft grass broom with a tight grip.', v: [['1 pc', PC, 1, 120, 99]] },
  { slug: 'garbage-bags', name: 'Garbage Bags (Medium, 30)', kn: 'ಕಸದ ಚೀಲಗಳು', cat: 'household', brand: 'swacch-home', kw: 'garbage bags dustbin bags kasa ಕಸ', tags: ['cleaning'], d: 'Medium biodegradable garbage bags.', v: [['30 bags', PK, 30, 99, 85]] },
  { slug: 'handloom-cotton-towel', name: 'Handloom Cotton Towel', kn: 'ಕೈಮಗ್ಗದ ಹತ್ತಿ ಟವೆಲ್', cat: 'household', brand: 'betageri-handloom', kw: 'towel tuvalu handloom cotton betageri ಟವೆಲ್ ಕೈಮಗ್ಗ', tags: ['handloom'], local: true, d: 'Absorbent cotton towel woven on handlooms in Betageri.', v: [['1 pc', PC, 1, 250, 220]] },
  { slug: 'handloom-bedsheet', name: 'Handloom Cotton Bedsheet', kn: 'ಕೈಮಗ್ಗದ ಹತ್ತಿ ಬೆಡ್‌ಶೀಟ್', cat: 'household', brand: 'betageri-handloom', kw: 'bedsheet handloom cotton betageri ಬೆಡ್‌ಶೀಟ್ ಹೊದಿಕೆ', tags: ['handloom'], local: true, d: 'Double bedsheet in traditional Betageri checks.', v: [['1 pc', PC, 1, 899, 799]] },
  // ── Personal care ──
  { slug: 'neem-bath-soap', name: 'Neem Bath Soap (4 × 100 g)', kn: 'ಬೇವಿನ ಸ್ನಾನದ ಸೋಪು', cat: 'personal-care', brand: 'kesari-care', kw: 'soap bath soap bevu neem sabun ಸೋಪು', tags: ['bath'], d: 'Neem and turmeric bath soap, pack of four.', v: [['4 × 100 g', PK, 4, 140, 120]] },
  { slug: 'coconut-hair-oil', name: 'Coconut Hair Oil', kn: 'ಕೊಬ್ಬರಿ ಎಣ್ಣೆ', cat: 'personal-care', brand: 'kesari-care', kw: 'coconut oil kobbari enne hair oil ಕೊಬ್ಬರಿ ಎಣ್ಣೆ', tags: ['hair'], d: 'Pure coconut oil for hair and skin.', v: [['200 ml', ML, 200, 95, 85], ['500 ml', ML, 500, 220, 195]] },
  { slug: 'herbal-toothpaste', name: 'Herbal Toothpaste', kn: 'ಗಿಡಮೂಲಿಕೆ ಟೂತ್‌ಪೇಸ್ಟ್', cat: 'personal-care', brand: 'kesari-care', kw: 'toothpaste paste clove neem ಪೇಸ್ಟ್', tags: ['oral care'], d: 'Clove and neem herbal toothpaste.', v: [['150 g', G, 150, 99, 89]] },
  { slug: 'shikakai-shampoo', name: 'Shikakai Shampoo', kn: 'ಶೀಗೆಕಾಯಿ ಶಾಂಪೂ', cat: 'personal-care', brand: 'kesari-care', kw: 'shampoo shikakai seegekai ಶಾಂಪೂ', tags: ['hair'], d: 'Mild shikakai and reetha shampoo.', v: [['180 ml', ML, 180, 150, 132]] },
  // ── Baby care ──
  { slug: 'baby-diapers-m', name: 'Baby Diapers (Medium, 20)', kn: 'ಮಗುವಿನ ಡೈಪರ್ (ಮಧ್ಯಮ)', cat: 'baby-care', brand: 'little-lotus', kw: 'diapers baby pants ಡೈಪರ್', tags: ['baby'], d: 'Pant-style diapers for 7–12 kg babies.', v: [['20 pcs', PK, 20, 449, 399]] },
  { slug: 'baby-wipes', name: 'Baby Wipes (72)', kn: 'ಮಗುವಿನ ವೈಪ್ಸ್', cat: 'baby-care', brand: 'little-lotus', kw: 'baby wipes ವೈಪ್ಸ್', tags: ['baby'], d: 'Alcohol-free water wipes.', v: [['72 pcs', PK, 72, 199, 169]] },
  { slug: 'baby-soap', name: 'Baby Soap', kn: 'ಮಗುವಿನ ಸೋಪು', cat: 'baby-care', brand: 'little-lotus', kw: 'baby soap ಸೋಪು', tags: ['baby'], d: 'Gentle glycerine baby soap.', v: [['75 g', G, 75, 65, 58]] },
  // ── Stationery ──
  { slug: 'long-notebook', name: 'Long Notebook (172 pages)', kn: 'ಉದ್ದ ನೋಟ್‌ಬುಕ್ (172 ಪುಟ)', cat: 'stationery', brand: 'vidya-stationers', kw: 'notebook book note pustaka ನೋಟ್‌ಬುಕ್', tags: ['school'], d: 'Ruled long notebook, 172 pages.', v: [['1 pc', PC, 1, 60, 52], ['6 pcs', PK, 6, 340, 295]] },
  { slug: 'ball-pens-blue', name: 'Ball Pens (Blue, 10)', kn: 'ಬಾಲ್ ಪೆನ್ (ನೀಲಿ)', cat: 'stationery', brand: 'vidya-stationers', kw: 'pen ball pen blue ಪೆನ್', tags: ['school'], d: 'Smooth-writing blue ball pens.', v: [['10 pcs', PK, 10, 100, 85]] },
  { slug: 'geometry-box', name: 'Geometry Box', kn: 'ಜ್ಯಾಮಿತಿ ಪೆಟ್ಟಿಗೆ', cat: 'stationery', brand: 'vidya-stationers', kw: 'geometry box compass instrument box ಕಂಪಾಸ್', tags: ['school'], d: 'Complete maths instrument set.', v: [['1 pc', PC, 1, 150, 129]] },
  // ── Electronics accessories ──
  { slug: 'usb-c-cable', name: 'USB-C Charging Cable (1 m)', kn: 'ಯುಎಸ್‌ಬಿ-ಸಿ ಚಾರ್ಜಿಂಗ್ ಕೇಬಲ್', cat: 'electronics-accessories', brand: 'voltedge', kw: 'usb c cable charger cable type c ಕೇಬಲ್', tags: ['mobile'], d: 'Braided 3 A USB-C cable.', v: [['1 pc', PC, 1, 299, 199]] },
  { slug: 'fast-charger-20w', name: '20W Fast Charger', kn: '20W ಫಾಸ್ಟ್ ಚಾರ್ಜರ್', cat: 'electronics-accessories', brand: 'voltedge', kw: 'charger adapter fast charger ಚಾರ್ಜರ್', tags: ['mobile'], d: 'USB-C PD 20 W wall charger with BIS certification.', v: [['1 pc', PC, 1, 799, 549]] },
  { slug: 'led-bulb-9w', name: 'LED Bulb 9W', kn: 'ಎಲ್‌ಇಡಿ ಬಲ್ಬ್ 9W', cat: 'electronics-accessories', brand: 'voltedge', kw: 'led bulb light bulb ಬಲ್ಬ್', tags: ['home'], d: 'Cool daylight 9 W LED bulb, B22 base.', v: [['1 pc', PC, 1, 120, 89]] },
  { slug: 'aa-batteries', name: 'AA Batteries (4)', kn: 'ಎಎ ಬ್ಯಾಟರಿ (4)', cat: 'electronics-accessories', brand: 'voltedge', kw: 'battery batteries aa cell ಬ್ಯಾಟರಿ', tags: ['home'], d: 'Alkaline AA batteries.', v: [['4 pcs', PK, 4, 90, 80]] },
  // ── Pharmacy (OTC) ──
  { slug: 'ors-sachets', name: 'ORS Electrolyte Sachets (5)', kn: 'ಒಆರ್‌ಎಸ್ ಪುಡಿ (5)', cat: 'pharmacy-otc', kw: 'ors electrolyte oral rehydration ಒಆರ್‌ಎಸ್', tags: ['health'], d: 'WHO-formula oral rehydration salts, orange flavour.', v: [['5 sachets', PK, 5, 100, 90]] },
  { slug: 'antiseptic-liquid', name: 'Antiseptic Liquid', kn: 'ಆಂಟಿಸೆಪ್ಟಿಕ್ ದ್ರಾವಣ', cat: 'pharmacy-otc', kw: 'antiseptic liquid first aid ಆಂಟಿಸೆಪ್ಟಿಕ್', tags: ['first aid'], d: 'Antiseptic disinfectant liquid for first aid.', v: [['100 ml', ML, 100, 75, 68]] },
  { slug: 'adhesive-bandages', name: 'Adhesive Bandages (20)', kn: 'ಬ್ಯಾಂಡೇಜ್ ಪಟ್ಟಿಗಳು', cat: 'pharmacy-otc', kw: 'bandage band aid plaster ಬ್ಯಾಂಡೇಜ್', tags: ['first aid'], d: 'Breathable fabric bandage strips.', v: [['20 pcs', PK, 20, 50, 45]] },
  { slug: 'digital-thermometer', name: 'Digital Thermometer', kn: 'ಡಿಜಿಟಲ್ ಥರ್ಮಾಮೀಟರ್', cat: 'pharmacy-otc', kw: 'thermometer fever ಥರ್ಮಾಮೀಟರ್ ಜ್ವರ', tags: ['health'], d: 'Fast-read digital thermometer.', v: [['1 pc', PC, 1, 250, 199]] },
  // ── Festive & pooja ──
  { slug: 'agarbatti-sandal', name: 'Agarbatti (Sandal)', kn: 'ಊದುಬತ್ತಿ (ಗಂಧ)', cat: 'festive-pooja', brand: 'santhe-daily', kw: 'agarbatti oodubatti incense sticks gandha ಊದುಬತ್ತಿ', tags: ['pooja'], fest: true, d: 'Sandalwood incense sticks.', v: [['100 g', G, 100, 60, 52]] },
  { slug: 'camphor', name: 'Camphor (Karpoora)', kn: 'ಕರ್ಪೂರ', cat: 'festive-pooja', kw: 'camphor karpoora kapur aarti ಕರ್ಪೂರ', tags: ['pooja'], fest: true, d: 'Pure camphor tablets for aarti.', v: [['50 g', G, 50, 70, 62]] },
  { slug: 'kumkum-arishina', name: 'Kumkum & Arishina Set', kn: 'ಕುಂಕುಮ ಮತ್ತು ಅರಿಶಿಣ', cat: 'festive-pooja', kw: 'kumkum arishina haldi kumkuma pooja ಕುಂಕುಮ', tags: ['pooja'], fest: true, d: 'Kumkum and turmeric, 50 g each.', v: [['2 × 50 g', PK, 2, 45, 40]] },
  { slug: 'clay-diyas', name: 'Clay Diyas (12)', kn: 'ಮಣ್ಣಿನ ಹಣತೆ (12)', cat: 'festive-pooja', kw: 'diya hanate deepa clay lamp deepavali ಹಣತೆ ದೀಪ', tags: ['pooja', 'deepavali'], local: true, fest: true, d: 'Hand-thrown clay diyas from potters in Gadag district.', v: [['12 pcs', PK, 12, 80, 65]] },
  { slug: 'cotton-wicks', name: 'Cotton Wicks (Batti, 100)', kn: 'ಹತ್ತಿ ಬತ್ತಿ', cat: 'festive-pooja', kw: 'wicks batti cotton wick deepa ಬತ್ತಿ', tags: ['pooja'], fest: true, d: 'Round cotton wicks for diyas.', v: [['100 pcs', PK, 100, 30, 25]] },
  { slug: 'marigold-flowers', name: 'Marigold Flowers (Chendu Hoovu)', kn: 'ಚೆಂಡು ಹೂವು', cat: 'festive-pooja', kw: 'marigold chendu hoovu flowers toran ಹೂವು', tags: ['pooja', 'flowers'], fest: true, d: 'Fresh orange marigolds for torana and pooja.', v: [['250 g', G, 250, 40, 35]] },
  { slug: 'pooja-coconut', name: 'Coconut (Pooja)', kn: 'ತೆಂಗಿನಕಾಯಿ', cat: 'festive-pooja', kw: 'coconut tenginakayi kayi nariyal ತೆಂಗಿನಕಾಯಿ', tags: ['pooja'], fest: true, d: 'Whole mature coconut with husk tuft.', v: [['1 pc', PC, 1, 35, 30]] },
];

// ───────────────────────────── Fulfilment locations ─────────────────────────────

const WAREHOUSES = [
  {
    code: 'WH-GDG-01',
    name: 'SANTHE Gadag Dark Store',
    addressLine: 'Plot 14, APMC Yard Road, Gadag',
    pincode: '582101',
    lat: 15.435,
    lng: 75.629,
    location: 'Gadag-Betageri',
    serviceRadiusKm: 6,
    staff: [
      { email: 'suresh@santhe.local', position: 'MANAGER' },
      { email: 'lakshmi@santhe.local', position: 'PICKER' },
    ],
    skip: [] as string[],
  },
  {
    code: 'WH-RON-01',
    name: 'SANTHE Ron Dark Store',
    addressLine: 'Station Road, near Veerabhadreshwara Temple, Ron',
    pincode: '582209',
    lat: 15.6985,
    lng: 75.728,
    location: 'Ron',
    serviceRadiusKm: 5,
    staff: [{ email: 'mahesh@santhe.local', position: 'MANAGER' }],
    // Smaller store: no electronics, handloom or baby wipes.
    skip: ['usb-c-cable', 'fast-charger-20w', 'handloom-bedsheet', 'baby-wipes', 'geometry-box', 'plum-cake', 'tender-coconut', 'watermelon'],
  },
];

interface ShopSeed {
  code: string;
  owner: string;
  name: string;
  nameKn: string;
  category: ShopCategory;
  description: string;
  phone: string;
  addressLine: string;
  pincode: string;
  lat: number;
  lng: number;
  location: string;
  serviceRadiusKm: number;
  status: 'APPROVED' | 'PENDING';
  businessName: string;
  gstin: string | null;
  categories: string[];
  /** price multiplier vs platform base price */
  priceFactor: number;
  avgPrepMinutes: number;
  merchant: { provider: 'PHONEPE' | 'GOOGLE_PAY' | 'PAYTM' | 'BANK_MERCHANT' | 'OTHER_UPI' };
}

const SHOPS: ShopSeed[] = [
  {
    code: 'SHP-GDG-001',
    owner: 'basavaraj@santhe.local',
    name: 'Shree Basaveshwar Kirana',
    nameKn: 'ಶ್ರೀ ಬಸವೇಶ್ವರ ಕಿರಾಣಿ',
    category: 'GROCERY',
    description: 'Family-run kirana near Bhishma Kere serving Gadag since 1998 – staples, oils, masalas and pooja items.',
    phone: '+919900000020',
    addressLine: 'Station Road, near Bhishma Kere, Gadag',
    pincode: '582101',
    lat: 15.429,
    lng: 75.628,
    location: 'Gadag-Betageri',
    serviceRadiusKm: 4,
    status: 'APPROVED',
    businessName: 'Shree Basaveshwar Kirana Stores',
    gstin: '29ABCPS1234K1Z5',
    categories: ['staples', 'rice-grains', 'atta-flours', 'dals-pulses', 'oils-masalas', 'snacks-namkeen', 'household', 'personal-care', 'festive-pooja', 'beverages'],
    priceFactor: 0.98,
    avgPrepMinutes: 10,
    merchant: { provider: 'PHONEPE' },
  },
  {
    code: 'SHP-GDG-002',
    owner: 'fathima@santhe.local',
    name: 'Hubballi Road Fresh Fruits & Vegetables',
    nameKn: 'ಹುಬ್ಬಳ್ಳಿ ರಸ್ತೆ ತಾಜಾ ಹಣ್ಣು ಮತ್ತು ತರಕಾರಿ',
    category: 'FRUITS_VEGETABLES',
    description: 'Fresh vegetables, fruits and flowers bought every morning at the Gadag APMC.',
    phone: '+919900000021',
    addressLine: 'Hubballi Road, opposite KSRTC Depot, Gadag',
    pincode: '582103',
    lat: 15.4255,
    lng: 75.615,
    location: 'Gadag-Betageri',
    serviceRadiusKm: 3.5,
    status: 'APPROVED',
    businessName: 'Nadaf Fresh Produce',
    gstin: null,
    categories: ['fresh-vegetables', 'fresh-fruits'],
    priceFactor: 0.95,
    avgPrepMinutes: 8,
    merchant: { provider: 'GOOGLE_PAY' },
  },
  {
    code: 'SHP-NRG-001',
    owner: 'prakash@santhe.local',
    name: 'Nargund Super Mart',
    nameKn: 'ನರಗುಂದ ಸೂಪರ್ ಮಾರ್ಟ್',
    category: 'SUPERMARKET',
    description: 'Nargund’s biggest supermarket – groceries, dairy, household and school needs under one roof.',
    phone: '+919900000022',
    addressLine: 'Main Bazaar Road, near Basaveshwar Circle, Nargund',
    pincode: '582207',
    lat: 15.7215,
    lng: 75.385,
    location: 'Nargund',
    serviceRadiusKm: 4,
    status: 'APPROVED',
    businessName: 'Kalburgi Retail Pvt Ltd',
    gstin: '29AAHCK4321M1Z2',
    categories: [
      'fresh-vegetables',
      'fresh-fruits',
      'dairy-breakfast',
      'staples',
      'rice-grains',
      'atta-flours',
      'dals-pulses',
      'oils-masalas',
      'snacks-namkeen',
      'bakery',
      'beverages',
      'household',
      'personal-care',
      'baby-care',
      'stationery',
      'electronics-accessories',
      'festive-pooja',
    ],
    priceFactor: 1.0,
    avgPrepMinutes: 12,
    merchant: { provider: 'BANK_MERCHANT' },
  },
  {
    code: 'SHP-LKM-001',
    owner: 'savitri@santhe.local',
    name: 'Lakshmeshwar Dairy & Bakery',
    nameKn: 'ಲಕ್ಷ್ಮೇಶ್ವರ ಡೈರಿ ಮತ್ತು ಬೇಕರಿ',
    category: 'DAIRY',
    description: 'Milk, curd, khova and fresh bakes from Lakshmeshwar – famous for our khova peda.',
    phone: '+919900000023',
    addressLine: 'Someshwara Temple Road, Lakshmeshwar',
    pincode: '582116',
    lat: 15.1265,
    lng: 75.47,
    location: 'Lakshmeshwar',
    serviceRadiusKm: 4,
    status: 'APPROVED',
    businessName: 'Hosamani Dairy & Bakery',
    gstin: null,
    categories: ['dairy-breakfast', 'bakery', 'snacks-namkeen', 'beverages'],
    priceFactor: 0.97,
    avgPrepMinutes: 10,
    merchant: { provider: 'PAYTM' },
  },
  {
    code: 'SHP-BTG-001',
    owner: 'iqbal@santhe.local',
    name: 'Betageri Medicals',
    nameKn: 'ಬೆಟಗೇರಿ ಮೆಡಿಕಲ್ಸ್',
    category: 'MEDICAL',
    description: 'Pharmacy and baby-care store on Betageri Main Road (awaiting approval).',
    phone: '+919900000024',
    addressLine: 'Betageri Main Road, near Bus Stand, Betageri',
    pincode: '582102',
    lat: 15.444,
    lng: 75.644,
    location: 'Gadag-Betageri',
    serviceRadiusKm: 3,
    status: 'PENDING',
    businessName: 'Mulla Medicals',
    gstin: null,
    categories: ['pharmacy-otc', 'baby-care', 'personal-care'],
    priceFactor: 1.0,
    avgPrepMinutes: 8,
    merchant: { provider: 'OTHER_UPI' },
  },
];

const RIDERS = [
  { email: 'manju@santhe.local', status: 'APPROVED' as const, vehicleType: 'MOTORCYCLE' as const, vehicleNumber: 'KA26 EB 4521', licenceNumber: 'KA2620190012345', zone: 'Gadag-Betageri' },
  { email: 'imran@santhe.local', status: 'APPROVED' as const, vehicleType: 'SCOOTER' as const, vehicleNumber: 'KA26 H 7788', licenceNumber: 'KA2620170045678', zone: 'Gadag-Betageri' },
  { email: 'vinod@santhe.local', status: 'PENDING' as const, vehicleType: 'EV_SCOOTER' as const, vehicleNumber: 'KA26 Q 1203', licenceNumber: 'KA2620220078901', zone: 'Gadag-Betageri' },
];

// ───────────────────────────── Helpers ─────────────────────────────

const rs = (rupees: number) => Math.round(rupees * 100);

/** Deterministic pseudo-random in [0, 1) from a string (stable across seed runs). */
function rand(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

/** EAN-13 in the 2x "restricted circulation" range, so it can never clash with a real product barcode. */
function internalEan(n: number): string {
  const base = `29${String(n).padStart(10, '0')}`;
  const sum = base.split('').reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return base + ((10 - (sum % 10)) % 10);
}

const skuFor = (slug: string, i: number) => `SN-${slug.toUpperCase()}-${i + 1}`;

function binFor(index: number): string {
  const aisle = String.fromCharCode(65 + (Math.floor(index / 24) % 6)); // A–F
  const rack = Math.floor(index / 4) % 6 + 1;
  const shelf = (index % 4) + 1;
  return `${aisle}${Math.floor(index / 144) + 1}-${String(rack).padStart(2, '0')}-${shelf}`;
}

/** A plainly fake QR placeholder. It is NOT a scannable code and contains no payment address. */
function sampleQrSvg(merchant: string, code: string): string {
  const cells: string[] = [];
  const n = 21;
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (finder(x, y)) continue;
      if (rand(`${code}:${x}:${y}`) > 0.55) cells.push(`<rect x="${20 + x * 10}" y="${60 + y * 10}" width="10" height="10"/>`);
    }
  }
  const finderBox = (x: number, y: number) =>
    `<rect x="${20 + x * 10}" y="${60 + y * 10}" width="70" height="70"/><rect x="${30 + x * 10}" y="${70 + y * 10}" width="50" height="50" fill="#fff"/><rect x="${40 + x * 10}" y="${80 + y * 10}" width="30" height="30"/>`;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 330" width="250" height="330" role="img" aria-label="Sample QR – not payable">
  <rect width="250" height="330" fill="#FFFDF8"/>
  <text x="125" y="30" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#23262A">${esc(merchant)}</text>
  <text x="125" y="48" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#4A4F55">${esc(code)} · development seed</text>
  <g fill="#1F5D3A" opacity="0.35">${cells.join('')}${finderBox(0, 0)}${finderBox(n - 7, 0)}${finderBox(0, n - 7)}</g>
  <g transform="rotate(-24 125 165)">
    <rect x="-10" y="140" width="270" height="50" fill="#B3261E"/>
    <text x="125" y="172" text-anchor="middle" font-family="Inter, sans-serif" font-size="20" font-weight="800" fill="#fff">SAMPLE – NOT PAYABLE</text>
  </g>
  <text x="125" y="300" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#B3261E">Replace with the merchant's verified UPI QR</text>
  <text x="125" y="315" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#B3261E">ಮಾದರಿ ಮಾತ್ರ – ಪಾವತಿ ಮಾಡಬೇಡಿ</text>
</svg>
`;
}

// ───────────────────────────── Seed ─────────────────────────────

export async function seedCore(prisma: PrismaClient) {
  const now = new Date();

  // Roles & permissions
  const permissionIds = new Map<string, string>();
  for (const code of Object.values(PERMISSIONS)) {
    const p = await prisma.permission.upsert({ where: { code }, create: { code, description: code.replace(/[:-]/g, ' ') }, update: {} });
    permissionIds.set(code, p.id);
  }
  const roleIds = new Map<RoleCode, string>();
  for (const code of ROLES) {
    const [name, description] = ROLE_NAMES[code];
    const role = await prisma.role.upsert({ where: { code }, create: { code, name, description, isSystem: true }, update: { name, description } });
    roleIds.set(code, role.id);
    await prisma.rolePermission.createMany({
      data: DEFAULT_ROLE_PERMISSIONS[code].map((perm) => ({ roleId: role.id, permissionId: permissionIds.get(perm)! })),
      skipDuplicates: true,
    });
  }
  console.log(`  roles ${ROLES.length}, permissions ${permissionIds.size}`);

  // Users (Argon2id, same parameters as the auth module)
  const userIds = new Map<string, string>();
  for (const u of USERS) {
    const passwordHash = await hash(DEMO_PASSWORD, { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: { email: u.email, phone: u.phone, fullName: u.fullName, passwordHash, status: 'ACTIVE', locale: u.locale ?? 'en', phoneVerified: true, emailVerified: true },
      update: { fullName: u.fullName, phone: u.phone, passwordHash, status: 'ACTIVE', deletedAt: null },
    });
    userIds.set(u.email, user.id);
    await prisma.userRole.createMany({ data: u.roles.map((r) => ({ userId: user.id, roleId: roleIds.get(r)! })), skipDuplicates: true });
    await prisma.customerProfile.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
    await prisma.notificationPreference.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
  }
  const adminId = userIds.get('admin@santhe.local')!;
  console.log(`  users ${USERS.length} (password ${DEMO_PASSWORD})`);

  // Locations, PIN codes, zones
  const locationIds = new Map<string, string>();
  const zoneIds = new Map<string, string>();
  for (const l of LOCATIONS) {
    const loc = await prisma.location.upsert({
      where: { name_district: { name: l.name, district: 'Gadag' } },
      create: { name: l.name, nameKn: l.nameKn, district: 'Gadag', centerLat: l.lat, centerLng: l.lng, isActive: true },
      update: { nameKn: l.nameKn, centerLat: l.lat, centerLng: l.lng, isActive: true, deletedAt: null },
    });
    locationIds.set(l.name, loc.id);
    for (const code of l.pins) {
      await prisma.pincode.upsert({ where: { code }, create: { code, locationId: loc.id }, update: { locationId: loc.id, isActive: true } });
    }
    const zoneData = { locationId: loc.id, name: l.zone, centerLat: l.lat, centerLng: l.lng, radiusKm: l.radiusKm, isActive: true, baseEtaMinutes: l.eta, ...ZONE_FEES };
    const existing = await prisma.serviceZone.findFirst({ where: { locationId: loc.id, name: l.zone } });
    const zone = existing
      ? await prisma.serviceZone.update({ where: { id: existing.id }, data: { ...zoneData, deletedAt: null } })
      : await prisma.serviceZone.create({ data: zoneData });
    zoneIds.set(l.name, zone.id);
  }
  console.log(`  locations ${LOCATIONS.length}, zones ${zoneIds.size}`);

  // Customer addresses
  const addresses: Array<{ email: string; label: string; line1: string; line2?: string; landmark: string; pincode: string; city: string; lat: number; lng: number; isDefault: boolean }> = [
    { email: 'asha@santhe.local', label: 'Home', line1: '12, 2nd Cross, Vidyanagar', landmark: 'Near Vidyadana Samiti School', pincode: '582103', city: 'Gadag', lat: 15.4325, lng: 75.6365, isDefault: true },
    { email: 'asha@santhe.local', label: 'Work', line1: 'Betageri Main Road, Shop 4, Patil Complex', landmark: 'Opposite Betageri Bus Stand', pincode: '582102', city: 'Betageri', lat: 15.4445, lng: 75.6455, isDefault: false },
    { email: 'ravi@santhe.local', label: 'Home', line1: 'Ward 7, Kasaba Oni', line2: 'Behind Shankarlinga Temple', landmark: 'Near Nargund Fort Road', pincode: '582207', city: 'Nargund', lat: 15.724, lng: 75.382, isDefault: true },
  ];
  for (const a of addresses) {
    const userId = userIds.get(a.email)!;
    const owner = USERS.find((u) => u.email === a.email)!;
    const data = {
      userId,
      label: a.label,
      contactName: owner.fullName,
      contactPhone: owner.phone,
      line1: a.line1,
      line2: a.line2 ?? null,
      landmark: a.landmark,
      pincode: a.pincode,
      city: a.city,
      lat: a.lat,
      lng: a.lng,
      isDefault: a.isDefault,
    };
    const existing = await prisma.customerAddress.findFirst({ where: { userId, label: a.label, deletedAt: null } });
    const row = existing ? await prisma.customerAddress.update({ where: { id: existing.id }, data }) : await prisma.customerAddress.create({ data });
    if (a.isDefault) await prisma.customerProfile.update({ where: { userId }, data: { defaultAddressId: row.id } });
  }

  // Categories (parents first)
  const categoryIds = new Map<string, string>();
  for (const [i, c] of CATEGORIES.entries()) {
    const data = {
      name: c.name,
      nameKn: c.nameKn,
      parentId: c.parent ? categoryIds.get(c.parent)! : null,
      sortOrder: i,
      isActive: true,
      commissionBps: c.commissionBps,
      taxBps: c.taxBps,
      deletedAt: null,
    };
    const cat = await prisma.category.upsert({ where: { slug: c.slug }, create: { slug: c.slug, ...data }, update: data });
    categoryIds.set(c.slug, cat.id);
  }

  const brandIds = new Map<string, string>();
  for (const b of BRANDS) {
    const row = await prisma.brand.upsert({ where: { slug: b.slug }, create: b, update: { name: b.name, isLocal: b.isLocal, deletedAt: null } });
    brandIds.set(b.slug, row.id);
  }

  // Products & variants
  const catDescKn = new Map(CATEGORIES.map((c) => [c.slug, c.descKn]));
  const variantsByProduct = new Map<string, Array<{ id: string; basePricePaise: number; mrpPaise: number }>>();
  const productCategory = new Map<string, string>();
  let eanCounter = 1;
  for (const p of PRODUCTS) {
    const data = {
      name: p.name,
      nameKn: p.kn,
      description: p.d,
      descriptionKn: catDescKn.get(p.cat) ?? null,
      categoryId: categoryIds.get(p.cat)!,
      brandId: p.brand ? brandIds.get(p.brand)! : null,
      // Representative Pexels stock photos (free licence) – replace with real product photos before launch.
      images: PRODUCT_IMAGES[p.slug] ? [PRODUCT_IMAGES[p.slug]!] : [],
      tags: p.tags ?? [],
      searchKeywords: `${p.name} ${p.kn} ${p.kw}`.toLowerCase(),
      isLocalSpecial: !!p.local,
      isFestival: !!p.fest,
      status: 'ACTIVE' as const,
      deletedAt: null,
    };
    const product = await prisma.product.upsert({ where: { slug: p.slug }, create: { slug: p.slug, ...data }, update: data });
    productCategory.set(p.slug, p.cat);
    const variants: Array<{ id: string; basePricePaise: number; mrpPaise: number }> = [];
    for (const [i, [label, unit, unitValue, mrp, price]] of p.v.entries()) {
      const sku = skuFor(p.slug, i);
      const vdata = { productId: product.id, label, unit, unitValue, mrpPaise: rs(mrp), basePricePaise: rs(price), isActive: true, deletedAt: null };
      const variant = await prisma.productVariant.upsert({
        where: { sku },
        create: { sku, barcode: internalEan(eanCounter), ...vdata },
        update: vdata,
      });
      eanCounter++;
      variants.push({ id: variant.id, basePricePaise: variant.basePricePaise, mrpPaise: variant.mrpPaise });
    }
    variantsByProduct.set(p.slug, variants);
  }
  console.log(`  categories ${CATEGORIES.length}, brands ${BRANDS.length}, products ${PRODUCTS.length}`);

  const qrDir = path.resolve(process.cwd(), 'uploads', 'qr');
  await mkdir(qrDir, { recursive: true });

  async function merchantQr(owner: { shopId?: string; warehouseId?: string }, provider: ShopSeed['merchant']['provider'], merchantName: string, code: string, approved: boolean) {
    const file = `sample-${code.toLowerCase()}.svg`;
    await writeFile(path.join(qrDir, file), sampleQrSvg(merchantName, code), 'utf8');
    const qrImageUrl = `/uploads/qr/${file}`;
    const where = owner.shopId ? { shopId: owner.shopId, qrImageUrl } : { warehouseId: owner.warehouseId, qrImageUrl };
    const data = {
      ownerType: owner.shopId ? ('SHOP' as const) : ('WAREHOUSE' as const),
      shopId: owner.shopId ?? null,
      warehouseId: owner.warehouseId ?? null,
      provider,
      merchantName,
      upiId: null, // samples never carry a payable UPI ID, so no upi:// intent link is produced
      qrImageUrl,
      isActive: true,
      ownershipStatus: approved ? ('APPROVED' as const) : ('PENDING' as const),
      verifiedById: approved ? adminId : null,
      verifiedAt: approved ? now : null,
      deletedAt: null,
    };
    const existing = await prisma.paymentMethod.findFirst({ where });
    if (existing) await prisma.paymentMethod.update({ where: { id: existing.id }, data });
    else await prisma.paymentMethod.create({ data });
  }

  // Warehouses, staff, inventory (opening stock written to the ledger once)
  let ledgerRows = 0;
  for (const w of WAREHOUSES) {
    const data = {
      name: w.name,
      addressLine: w.addressLine,
      pincode: w.pincode,
      lat: w.lat,
      lng: w.lng,
      zoneId: zoneIds.get(w.location)!,
      serviceRadiusKm: w.serviceRadiusKm,
      isActive: true,
      openingTime: '06:00',
      closingTime: '23:00',
      maxOrdersPerHour: 60,
      avgPickMinutes: 6,
      deletedAt: null,
    };
    const wh = await prisma.warehouse.upsert({ where: { code: w.code }, create: { code: w.code, ...data }, update: data });
    for (const s of w.staff) {
      const userId = userIds.get(s.email)!;
      await prisma.warehouseStaff.upsert({
        where: { warehouseId_userId: { warehouseId: wh.id, userId } },
        create: { warehouseId: wh.id, userId, position: s.position, isActive: true },
        update: { position: s.position, isActive: true },
      });
    }
    let index = 0;
    for (const p of PRODUCTS) {
      if (w.skip.includes(p.slug)) continue;
      for (const [vi, v] of variantsByProduct.get(p.slug)!.entries()) {
        const key = `${w.code}:${p.slug}:${vi}`;
        // A few deliberate stock-outs and low-stock rows so the UI states can be seen.
        const r = rand(key);
        const qty = r < 0.04 ? 0 : r < 0.1 ? 4 : 20 + Math.floor(rand(`${key}:q`) * 100);
        const discountBps = rand(`${key}:d`) < 0.2 ? 500 : 0;
        const existing = await prisma.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: wh.id, variantId: v.id } } });
        if (existing) {
          await prisma.warehouseInventory.update({
            where: { id: existing.id },
            data: { pricePaise: v.basePricePaise, discountBps, binLocation: existing.binLocation ?? binFor(index), isListed: true },
          });
        } else {
          await prisma.warehouseInventory.create({
            data: { warehouseId: wh.id, variantId: v.id, pricePaise: v.basePricePaise, discountBps, availableQty: qty, lowStockAt: 10, binLocation: binFor(index), isListed: true },
          });
          if (qty > 0) {
            await prisma.inventoryTransaction.create({
              data: { sourceType: 'WAREHOUSE', warehouseId: wh.id, variantId: v.id, type: 'INWARD', quantity: qty, balanceAfter: qty, reason: 'Opening stock (development seed)' },
            });
            ledgerRows++;
          }
        }
        index++;
      }
    }
    await merchantQr({ warehouseId: wh.id }, 'BANK_MERCHANT', `SANTHE Retail – ${w.code}`, w.code, true);
  }
  console.log(`  warehouses ${WAREHOUSES.length}`);

  // Retailers, shops, shop inventory
  for (const s of SHOPS) {
    const ownerId = userIds.get(s.owner)!;
    // Masked dummy bank details – never real account numbers in seed data.
    await prisma.retailerProfile.upsert({
      where: { userId: ownerId },
      create: { userId: ownerId, businessName: s.businessName, gstin: s.gstin, bankAccountNo: `XXXXXXXX${s.phone.slice(-4)}`, bankIfsc: 'DEMO0000001', bankHolder: USERS.find((u) => u.email === s.owner)!.fullName },
      update: { businessName: s.businessName, gstin: s.gstin },
    });
    const approved = s.status === 'APPROVED';
    const data = {
      ownerId,
      name: s.name,
      nameKn: s.nameKn,
      category: s.category,
      description: s.description,
      phone: s.phone,
      email: s.owner,
      addressLine: s.addressLine,
      pincode: s.pincode,
      lat: s.lat,
      lng: s.lng,
      zoneId: zoneIds.get(s.location)!,
      serviceRadiusKm: s.serviceRadiusKm,
      photos: [] as string[],
      licences: [{ type: 'TRADE_LICENCE', number: `GDG/TL/2024/${s.code.slice(-3)}`, url: null }] as Prisma.InputJsonValue,
      status: s.status,
      isOpen: approved,
      openingTime: '07:00',
      closingTime: '22:00',
      avgPrepMinutes: s.avgPrepMinutes,
      approvedAt: approved ? now : null,
      approvedById: approved ? adminId : null,
      deletedAt: null,
    };
    const shop = await prisma.shop.upsert({ where: { code: s.code }, create: { code: s.code, ...data }, update: data });

    for (const p of PRODUCTS) {
      if (!s.categories.includes(productCategory.get(p.slug)!)) continue;
      for (const [vi, v] of variantsByProduct.get(p.slug)!.entries()) {
        const key = `${s.code}:${p.slug}:${vi}`;
        if (rand(`${key}:skip`) < 0.15) continue; // shops do not stock everything
        const jitter = 1 + (rand(`${key}:p`) - 0.5) * 0.06;
        const price = Math.min(v.mrpPaise, Math.round((v.basePricePaise * s.priceFactor * jitter) / 100) * 100);
        const r = rand(key);
        const qty = r < 0.05 ? 0 : 5 + Math.floor(rand(`${key}:q`) * 40);
        const existing = await prisma.shopInventory.findUnique({ where: { shopId_variantId: { shopId: shop.id, variantId: v.id } } });
        if (existing) {
          await prisma.shopInventory.update({ where: { id: existing.id }, data: { pricePaise: price, isListed: true } });
        } else {
          await prisma.shopInventory.create({
            data: { shopId: shop.id, variantId: v.id, pricePaise: price, discountBps: rand(`${key}:d`) < 0.15 ? 1000 : 0, availableQty: qty, lowStockAt: 5, isListed: true },
          });
          if (qty > 0) {
            await prisma.inventoryTransaction.create({
              data: { sourceType: 'SHOP', shopId: shop.id, variantId: v.id, type: 'INWARD', quantity: qty, balanceAfter: qty, reason: 'Opening stock (development seed)' },
            });
            ledgerRows++;
          }
        }
      }
    }
    await merchantQr({ shopId: shop.id }, s.merchant.provider, s.businessName, s.code, approved);
  }
  console.log(`  shops ${SHOPS.length}, opening-stock ledger rows ${ledgerRows}`);

  // Delivery partners (online=false until they go online in the rider app)
  for (const r of RIDERS) {
    const userId = userIds.get(r.email)!;
    const documents = [
      { type: 'DRIVING_LICENCE', url: null, verified: r.status === 'APPROVED' },
      { type: 'RC', url: null, verified: r.status === 'APPROVED' },
    ];
    const data = {
      status: r.status,
      vehicleType: r.vehicleType,
      vehicleNumber: r.vehicleNumber,
      licenceNumber: r.licenceNumber,
      documents,
      homeZoneId: zoneIds.get(r.zone)!,
      deletedAt: null,
    };
    await prisma.deliveryPartner.upsert({ where: { userId }, create: { userId, isOnline: false, ...data }, update: data });
  }

  // Coupons
  const yearAhead = new Date(now.getTime() + 365 * 86_400_000);
  const yesterday = new Date(now.getTime() - 86_400_000);
  const coupons = [
    { code: 'WELCOME50', description: '₹50 off your first order above ₹249', type: 'FLAT' as const, valueBps: 0, flatPaise: 5000, maxDiscountPaise: null, minOrderPaise: 24900, perUserLimit: 1, sourceType: null },
    { code: 'SANTHE10', description: '10% off, up to ₹75', type: 'PERCENT' as const, valueBps: 1000, flatPaise: 0, maxDiscountPaise: 7500, minOrderPaise: 14900, perUserLimit: 3, sourceType: null },
    { code: 'FREEDEL', description: 'Free delivery on orders above ₹99', type: 'FREE_DELIVERY' as const, valueBps: 0, flatPaise: 0, maxDiscountPaise: null, minOrderPaise: 9900, perUserLimit: 3, sourceType: null },
    { code: 'LOCAL15', description: '15% off at local shops, up to ₹100', type: 'PERCENT' as const, valueBps: 1500, flatPaise: 0, maxDiscountPaise: 10000, minOrderPaise: 19900, perUserLimit: 2, sourceType: 'SHOP' as const },
  ];
  for (const c of coupons) {
    const data = { ...c, startsAt: yesterday, endsAt: yearAhead, isActive: true, deletedAt: null };
    await prisma.coupon.upsert({ where: { code: c.code }, create: data, update: data });
  }

  // Promotions (home carousel + festival collection)
  const promotions = [
    { title: 'Fresh from Gadag farms', titleKn: 'ಗದಗದ ಹೊಲಗಳಿಂದ ತಾಜಾ', subtitle: 'Vegetables and fruits from local growers, delivered today', linkUrl: '/c/fruits-vegetables', placement: 'HOME_CAROUSEL', sortOrder: 1 },
    { title: '₹50 off your first order', titleKn: 'ಮೊದಲ ಆರ್ಡರ್‌ಗೆ ₹50 ರಿಯಾಯಿತಿ', subtitle: 'Use WELCOME50 on orders above ₹249', linkUrl: '/search?collection=offers', placement: 'HOME_CAROUSEL', sortOrder: 2 },
    { title: 'Local Gadag specials', titleKn: 'ಸ್ಥಳೀಯ ಗದಗ ವಿಶೇಷಗಳು', subtitle: 'Girmit mix, khova peda, gaana oil and Betageri handloom', linkUrl: '/search?collection=local', placement: 'LOCAL_SPECIAL', sortOrder: 3 },
    { title: 'Festival & pooja essentials', titleKn: 'ಹಬ್ಬ ಮತ್ತು ಪೂಜಾ ಸಾಮಗ್ರಿ', subtitle: 'Diyas, holige, marigold and everything for the festival', linkUrl: '/search?collection=festival', placement: 'FESTIVAL', sortOrder: 4 },
  ];
  for (const p of promotions) {
    const data = { ...p, imageUrl: null, startsAt: yesterday, endsAt: yearAhead, isActive: true };
    const existing = await prisma.promotion.findFirst({ where: { title: p.title } });
    if (existing) await prisma.promotion.update({ where: { id: existing.id }, data });
    else await prisma.promotion.create({ data });
  }

  // Settings: defaults only where an admin has not saved a value yet.
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, description: 'Default from apps/api/src/lib/settings.ts', updatedById: adminId },
      update: {},
    });
  }
  console.log('  coupons, promotions, settings done');
}
