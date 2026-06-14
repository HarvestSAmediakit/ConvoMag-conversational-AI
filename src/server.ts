import express from 'express';
import cookieParser from 'cookie-parser';
import session from 'express-session';
import { createServer } from 'http';
import { GoogleGenAI, Modality, LiveServerMessage } from "@google/genai";
import { WebSocketServer } from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import { db } from './db/index';
import * as schema from './db/schema';
import { eq, and, or, desc, sql } from 'drizzle-orm';
import { advertiserContext, roadAheadContext, bbqContext, leadershipContext } from './contexts';
import fs from 'fs';
import Stripe from 'stripe';
import * as pdfParse from 'pdf-parse';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth, AuthRequest } from './middleware/auth';
import { tenantGuard } from './middleware/tenant';
import { withTenant } from './lib/convo-mag/db';
import { logAction, logGeminiCall } from './lib/audit-logger';
import { getStorageProvider } from './lib/storage-provider';
import { AIFactoryService } from './services/ai-factory';
import { ingestDocument, performRagRetrieval } from './services/ai';
import { processBillingWebhook } from './lib/convo-mag/billing';
import { MetadataFactory } from './services/metadata-factory';
import { tenantWhere, getTenantId } from './lib/tenant';
import { AgriIntelligenceService } from './services/agri-intelligence';
import { VideoSummarizerService } from './services/video-summarizer';

dotenv.config();

const app = express();
app.use(cookieParser());
app.use(session({
  secret: process.env.JWT_SECRET || 'super-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 // 24 hours
  },
}));

// Stripe Webhook MUST be defined before global body parsers to receive raw body for verification
app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.headers['stripe-signature'] as string;
  const stripeClient = getStripe();
  
  if (!signature || !stripeClient) {
    return res.status(400).json({ error: 'Missing webhook verification requirements' });
  }

  let stripeEvent: Stripe.Event;

  try {
    stripeEvent = stripeClient.webhooks.constructEvent(
      req.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET || ''
    );
  } catch (err: any) {
    console.error(`Webhook Signature validation failure: ${err.message}`);
    return res.status(400).json({ error: `Signature Validation Failed: ${err.message}` });
  }

  try {
    await processBillingWebhook(stripeEvent);
    return res.json({ received: true });
  } catch (error: any) {
    console.error(`Database synchronization failed: ${error.message}`);
    return res.status(500).json({ error: 'Failed to synchronize billing state' });
  }
});

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });

let aiInstance: GoogleGenAI | null = null;
const getAi = () => {
  if (!aiInstance) {
    aiInstance = new GoogleGenAI({ 
      apiKey: process.env.GEMINI_API_KEY || "",
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiInstance;
};

app.set('trust proxy', 1);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
// Global authentication middleware mapping signed JWT headers
// Note: We use requireAuth for protected routes selectively instead of globally if needed,
// but for this migration we'll check req.user where it was used before.
app.use(async (req: any, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const { adminAuth } = await import('./lib/firebase-admin');
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
    } catch (error) {
      // Token exists but invalid/expired - we don't block here, just don't set req.user
    }
  }
  next();
});

const uploadsDir = path.join('/tmp', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Health check endpoint
app.get('/api/health', (req, res) => {
  const diagnostics = {
    status: 'ok',
    time: new Date().toISOString(),
    dbConfigured: !!(process.env.SQL_HOST || process.env.DATABASE_URL),
    geminiConfigured: !!(process.env.GEMINI_API_KEY)
  };
  res.json(diagnostics);
});

// Mock Auth Endpoints for Local Dev
app.post('/api/auth/login', (req, res) => {
  res.json({ token: 'mock-jwt-token', user: { uid: 'dev_user_1', email: req.body.email, name: 'Admin', role: 'publisher' } });
});

app.post('/api/auth/register', (req, res) => {
  res.json({ token: 'mock-jwt-token', user: { uid: 'dev_user_1', email: req.body.email, name: req.body.name || 'Admin', role: 'publisher' } });
});

// --- User Authentication Endpoints ---

// Sync Firebase user with Cloud SQL
app.post('/api/auth/sync', requireAuth, async (req: any, res) => {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { uid, email, name } = req.user;
  
  if (!email) return res.status(400).json({ error: 'Email is required from auth provider' });

  try {
    const tenantId = `tenant_${uid.substring(0, 8)}`;
    const createdAt = new Date();

    // Drizzle Upsert for User
    const [user] = await db.insert(schema.users)
      .values({
        id: uid, // Use Firebase UID as PK
        uid: uid,
        email: email,
        password: 'LINKED_TO_FIREBASE',
        name: name || email.split('@')[0],
        role: 'publisher',
        tenantId: tenantId,
        createdAt: createdAt,
      })
      .onConflictDoUpdate({
        target: schema.users.id,
        set: {
          lastLoginAt: createdAt,
        }
      })
      .returning();

    // Ensure publisher entry exists for the user's tenant
    await db.insert(schema.publishers)
      .values({
        id: `pub_${uid.substring(0, 8)}`,
        tenantId: user.tenantId,
        name: `${user.name}'s Media Hub`,
        slug: `hub-${uid.substring(0, 8)}`,
        createdAt: createdAt,
      })
      .onConflictDoNothing();

    await logAction({
      tenantId: user.tenantId,
      userId: user.id,
      action: 'USER_SYNCED',
      req
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenant_id: user.tenantId
      }
    });
  } catch (err: any) {
    console.error('Sync Failure:', err);
    res.status(500).json({ error: 'Database synchronization failed: ' + err.message });
  }
});

// --- Compliance & Legal ---

app.get('/api/compliance/legal', (req, res) => {
  res.json({
    privacyPolicy: "ConvoMag AI respects your data. (Detailed POPIA/GDPR logic here...)",
    termsOfService: "By using ConvoMag AI, you agree to our terms...",
    cookies: "We use strictly necessary functional and analytical cookies.",
    version: "2026.1.0"
  });
});

app.post('/api/compliance/consent', requireAuth, tenantGuard, async (req: any, res) => {
  const { consentType, version } = req.body;
  
  try {
    const id = `consent_${uuidv4().substring(0, 8)}`;
    await db.insert(schema.formsLegalConsents).values({
      id,
      userId: req.user.uid,
      consentType,
      version,
      ipAddress: req.ip || '',
      createdAt: new Date(),
    });

    await logAction({
      tenantId: req.tenantId,
      userId: req.user.uid,
      action: 'CONSENT_GIVEN',
      metadata: { consentType, version },
      req
    });

    res.json({ status: 'recorded' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to record consent' });
  }
});

// --- Enhanced OAuth Flow Initiation (Skill-aligned) ---

app.get('/api/auth/oauth/url', (req, res) => {
  const { provider } = req.query;
  const redirectUri = `${req.protocol}://${req.get('host')}/api/auth/oauth/callback`;
  
  // Construct OAuth URL (Example for Google)
  const providerUrls: Record<string, string> = {
    google: 'https://accounts.google.com/o/oauth2/v2/auth',
    microsoft: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
  };

  const authUrl = providerUrls[provider as string] || providerUrls.google;
  const params = new URLSearchParams({
    client_id: process.env.OAUTH_CLIENT_ID || 'mock_client_id',
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: uuidv4()
  });

  res.json({ url: `${authUrl}?${params.toString()}` });
});

app.get(['/api/auth/oauth/callback', '/api/auth/oauth/callback/'], async (req, res) => {
  // Exchange code for token (Mocked for now)
  
  // Set session
  (req as any).session.user = { id: 'mock_user_id', email: 'user@example.com' };

  res.redirect('/home');
});

// Retrieve active user profile context
app.get('/api/auth/me', (req: any, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized. No active session found.' });
  }
  res.json({ user: req.user });
});

// --- Phase 3: Market Leadership APIs ---

// Trigger AI Factory Ecosystem Generation
app.post('/api/factory/generate-ecosystem', requireAuth, tenantGuard, async (req: any, res) => {
  const { magazineId } = req.body;
  const tenantId = req.tenantId;

  try {
    const result = await AIFactoryService.generateEcosystem(magazineId, tenantId);
    
    await logAction({
      tenantId,
      userId: req.user.uid,
      action: 'ECOSYSTEM_GENERATED',
      resourceType: 'magazine',
      resourceId: magazineId,
      req
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Factory generation failed' });
  }
});

// Get AI Agents for the marketplace
app.get('/api/marketplace/agents', requireAuth, tenantGuard, async (req: any, res) => {
  const tenantId = req.tenantId;
  const agents = await db.select().from(schema.aiAgents).where(or(eq(schema.aiAgents.tenantId, tenantId), eq(schema.aiAgents.tenantId, 'system')));
  res.json(agents);
});

// Enterprise Knowledge Hub - List Resources
app.get('/api/enterprise/kb', requireAuth, tenantGuard, async (req: any, res) => {
  const tenantId = req.tenantId;
  const resources = await db.select().from(schema.enterpriseKb).where(eq(schema.enterpriseKb.tenantId, tenantId));
  res.json(resources);
});
const samplePdfPath = path.join(uploadsDir, 'sample.pdf');
if (!fs.existsSync(samplePdfPath)) {
  const b64 = "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNCAwIFI+Pj4+L01lZGlhQm94WzAgMCA1OTUgODQyXS9Db250ZW50cyA1IDAgUj4+ZW5kb2JqCjQgMCBvYmo8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZWx2ZXRpY2E+PmVuZG9iago1IDAgb2JqPDwvTGVuZ3RoIDE0MD4+c3RyZWFtCkJUCi9GMSAyNCBUZgo3MCA3MDAgVGQKKENvbnZvTWFnIEFpIERpZ2l0YWwgRWRpdGlvbikgVGoKMCAtNjAgVGQKKENsaWNrIE1pYyBidXR0b24gdG8gdGFsayB0byB5b3VyIEFJIGNvbXBhbmlvbiBiZWxvdyEpIFRqCjAgLTMwIFRkCihUaGlzIGlzIGFuIG9mZmxpbmUgaW50ZXJhY3RpdmUgcmVhZGluZyBzZXNzaW9uLikgVGoKRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1NiAwMDAwMCBuIAowMDAwMDAwMTExIDAwMDAwIG4gCjAwMDAwMDAyMTIgMDAwMDAgbiAKMDAwMDAwMDI4MyAwMDAwMCBuIAp0cmFpbGVyCjw8L1NpemUgNi9Sb290IDEgMCBSPj4Kc3RhcnR4cmVmCjQ3NgolJUVPRgo=";
  fs.writeFileSync(samplePdfPath, Buffer.from(b64, 'base64'));
}
app.use('/uploads', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', '*');
  next();
}, express.static(uploadsDir));

// --- Stripe Integration ---
let stripe: Stripe | null = null;
const getStripe = () => {
  if (!stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      console.warn('STRIPE_SECRET_KEY not found. Stripe features will be disabled.');
      return null;
    }
    stripe = new Stripe(key);
  }
  return stripe;
};

app.post('/api/stripe/create-checkout-session', async (req, res) => {
  try {
    const stripeClient = getStripe();
    if (!stripeClient) {
      return res.status(503).json({ error: 'Stripe service unavailable' });
    }

    const { priceId, magazineId } = req.body;
    
    // In a real app, you'd find the price in your DB or Stripe
    // For this demo, let's use a dynamic price if none provided
    const session = await stripeClient.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: magazineId ? `Premium Access: ${magazineId}` : 'ConvoMag Pro Subscription',
              description: 'Unlock AI companion, high-quality TTS, and advanced interactive features.',
            },
            unit_amount: priceId === 'annual' ? 9900 : 999, // $99.00 or $9.99
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: `${process.env.APP_URL || 'http://localhost:3000'}/hub?payment=success&mag=${magazineId || 'pro'}`,
      cancel_url: `${process.env.APP_URL || 'http://localhost:3000'}/hub?payment=cancel`,
    });

    res.json({ id: session.id });
  } catch (error: any) {
    console.error('Stripe Session Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// initDb() is already called at the bottom of db.ts module load
// initDb();

// --- API Routes for Database ---

// Get analytics for a magazine
app.get('/api/magazines/:id/analytics', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const id = req.params.id;
    const tenantId = req.tenantId;

    const [magazine] = await db.select().from(schema.magazines).where(and(eq(schema.magazines.id, id), eq(schema.magazines.tenantId, tenantId)));
    if (!magazine) return res.status(404).json({ error: 'Magazine not found' });
    
    res.json({
      stats: [
        { label: 'Total Readers', value: magazine.viewCount || 0, trend: 12.5 },
        { label: 'Podcast Plays', value: magazine.listenCount || 0, trend: 18.1 },
        { label: 'Avg. Read Time', value: '14m 20s', trend: 5.2 },
        { label: 'Link Clicks', value: Math.floor((magazine.viewCount || 0) * 0.3), trend: -2.4 },
      ],
      topPages: [
        { page: 1, views: Math.floor((magazine.viewCount || 0) * 0.9), title: 'Cover' },
        { page: 4, views: Math.floor((magazine.viewCount || 0) * 0.6), title: 'Featured Article' },
        { page: Math.floor((magazine.pageCount || 10) / 2), views: Math.floor((magazine.viewCount || 0) * 0.4), title: 'Advertiser Spread' },
      ],
      devices: {
        mobile: 65,
        desktop: 25,
        tablet: 10
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

// Get advertiser details
app.get('/api/advertisers/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenantId;

    const [advertiser] = await db.select().from(schema.advertisers).where(and(eq(schema.advertisers.id, id), eq(schema.advertisers.tenantId, tenantId)));
    
    if (!advertiser) {
      // Fallback for demo portability
      const mockAdvertisers: Record<string, any> = {
        'toyota': { id: 'toyota', brandName: 'Toyota South Africa', description: 'Lead the way with Toyota.', rating: 4.8 },
        'stihl': { id: 'stihl', brandName: 'STIHL Forestry', description: 'Premium chainsaws and equipment.', rating: 4.9 }
      };
      const fallback = mockAdvertisers[id] || { id, brandName: id.toUpperCase() + ' Corp', rating: 4.5 };
      return res.json(fallback);
    }
    
    const products = await db.select().from(schema.advertiserProducts).where(eq(schema.advertiserProducts.advertiserId, id));
    res.json({ ...advertiser, products });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch advertiser' });
  }
});

// GET advertiser analytics
app.get('/api/advertiser/analytics', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const stats = [
      { label: 'Total Ad Views', value: '1,247,592', change: 12.5, type: 'count' },
      { label: 'Voice Q&A Engagements', value: '89,431', change: 24.8, type: 'count' },
      { label: 'Avg. Engagement Time', value: '2m 14s', change: 5.2, type: 'time' },
      { label: 'Unique Readers', value: '412,900', change: 18.1, type: 'count' },
    ];

    const campaigns = [
      { name: "Rolex Submariner Cover Ad", type: "Full Page", page: '4', conversion: "4.2%", mentions: 1240, img: "https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&q=80&w=400" },
      { name: "John Deere 8R Series Tractor", type: "Half Page", page: '28', conversion: "6.1%", mentions: 3450, img: "https://images.unsplash.com/photo-1592984501438-eeb66babbd16?auto=format&fit=crop&q=80&w=400" },
      { name: "Kynoch Dynamic Foliar", type: "Spread", page: '14', conversion: "5.4%", mentions: 2100, img: "https://images.unsplash.com/photo-1592984552484-966967086884?auto=format&fit=crop&q=80&w=400" },
    ];

    const conversationLog = [
      { q: "What tractor handles heavy wet clay best?", ans: "...John Deere 8R Series offers superior traction and is featured in this issue...", match: "John Deere", time: "2m ago" },
      { q: "Are there alternatives for late planting?", ans: "...Kynoch's accelerated growth blend (Page 14) can help mitigate short season risks...", match: "Kynoch Fertilizer", time: "14m ago" },
      { q: "What's the price of the XC90?", ans: "...The Volvo XC90 starts at R1.4M as per their feature on page 12...", match: "Volvo", time: "1h ago" },
      { q: "Is precision irrigation worth the ROI?", ans: "...Yes, Netafim (see ad on back cover) reports a 30% water saving...", match: "Netafim", time: "3h ago" },
    ];

    res.json({ stats, campaigns, conversationLog });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch advertiser analytics' });
  }
});

// Get all magazines
app.get('/api/magazines', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    let magazines: any[];
    // Multi-tenant isolation: Publishers only see their own publications
    const userTenantId = req.tenantId;
    magazines = await db.select().from(schema.magazines).where(eq(schema.magazines.tenantId, userTenantId)).orderBy(desc(schema.magazines.createdAt));
    
    res.json(
      magazines.map((m: any) => ({
        ...m,
        aiEnabled: !!m.aiEnabled,
        ttsEnabled: !!m.ttsEnabled,
        chatEnabled: !!m.chatEnabled,
        hardcover: !!m.hardcover,
        soundEnabled: m.soundEnabled !== undefined ? !!m.soundEnabled : true,
        rtl: !!m.rtl,
        themeBackground: m.themeBackground || 'slate',
        logoUrl: m.logoUrl || '',
        pageTransitionsSpeed: m.pageTransitionsSpeed !== undefined ? Number(m.pageTransitionsSpeed) : 1000
      }))
    );
  } catch (error) {
    console.error('Fetch Magazines Error:', error);
    // FALLBACK ON DB ERROR
    res.json([]);
  }
});

// Proxy endpoint to download external PDFs to circumvent CORS errors on the client
app.get('/api/proxy-pdf', async (req, res) => {
  const targetUrl = req.query.url as string;
  if (!targetUrl) {
    return res.status(400).send('Missing url parameter');
  }
  try {
    const parsedUrl = new URL(targetUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return res.status(400).send('Invalid protocol');
    }
    
    const response = await fetch(targetUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch PDF: ${response.statusText}`);
    }
    const contentType = response.headers.get('content-type') || 'application/pdf';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    res.send(buffer);
  } catch (error: any) {
    console.error("Proxy PDF failure, sending local sample fallback:", error);
    const samplePdfPath = path.join(process.cwd(), 'uploads', 'sample.pdf');
    if (fs.existsSync(samplePdfPath)) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.sendFile(samplePdfPath);
    } else {
      res.status(500).send("Failed to proxy PDF: " + error.message);
    }
  }
});

// Helper to resolve magazine configs using Cloud SQL with high-fidelity preset fallbacks
async function resolveMagazine(id: string, tenantId?: string) {
  try {
    const query = db.select().from(schema.magazines).where(eq(schema.magazines.id, id));
    if (tenantId) {
       query.where(and(eq(schema.magazines.id, id), tenantWhere(schema.magazines.tenantId, tenantId)));
    }
    const [dbMag] = await query;
    if (dbMag) return dbMag;
  } catch (err) {
    console.warn("Database lookup failed, returning preset config:", err);
  }

  // Premium fallback preset values matching the list of magazines
  const presets: Record<string, any> = {
    'mag_harvest_82': {
      id: 'mag_harvest_82',
      publisherId: 'pub_1',
      title: 'Harvest SA June 2026',
      slug: 'harvest-sa-june-2026',
      coverUrl: 'https://images.unsplash.com/photo-1595974482597-4b8da8879bc5?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 84,
      viewCount: 2450,
      listenCount: 610,
      aiPersonality: 'Expert Agricultural Consultant',
      aiContext: advertiserContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'emerald',
      pageTransitionsSpeed: 1000,
      soundEnabled: 1,
      hardcover: 0
    },
    'paper_wsj': {
      id: 'paper_wsj',
      publisherId: 'pub_1',
      title: 'The Wall Street Journal AI Edition',
      slug: 'wsj-ai-edition',
      coverUrl: 'https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 16,
      viewCount: 15300,
      listenCount: 2950,
      aiPersonality: 'Financial News Agent',
      aiContext: leadershipContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'slate',
      pageTransitionsSpeed: 800,
      soundEnabled: 1,
      hardcover: 0
    },
    'paper_twp': {
      id: 'paper_twp',
      publisherId: 'pub_1',
      title: 'The Washington Post',
      slug: 'washington-post',
      coverUrl: 'https://images.unsplash.com/photo-1622323530758-dc65df06059d?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 24,
      viewCount: 9280,
      listenCount: 1200,
      aiPersonality: 'Editorial Analyst',
      aiContext: leadershipContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'neutral',
      pageTransitionsSpeed: 950,
      soundEnabled: 1,
      hardcover: 0
    },
    'paper_leadership': {
      id: 'paper_leadership',
      publisherId: 'pub_1',
      title: 'Leadership SA Monthly',
      slug: 'leadership-sa-monthly',
      coverUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 48,
      viewCount: 1850,
      listenCount: 300,
      aiPersonality: 'Corporate Strategist',
      aiContext: leadershipContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'amber',
      pageTransitionsSpeed: 1000,
      soundEnabled: 1,
      hardcover: 0
    },
    'paper_bbq': {
      id: 'paper_bbq',
      publisherId: 'pub_2',
      title: 'Black Business Quarterly',
      slug: 'black-business-quarterly',
      coverUrl: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 40,
      viewCount: 3100,
      listenCount: 450,
      aiPersonality: 'Business Intelligence Consultant',
      aiContext: bbqContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'slate',
      pageTransitionsSpeed: 1000,
      soundEnabled: 1,
      hardcover: 0
    },
    'mag_rs': {
      id: 'mag_rs',
      publisherId: 'pub_1',
      title: 'Retail Tech & Security Digest',
      slug: 'retail-tech-security-digest',
      coverUrl: 'https://images.unsplash.com/photo-1542744094-3a31f103e35f?auto=format&fit=crop&q=80&w=400',
      pdfUrl: 'https://raw.githubusercontent.com/mozilla/pdf.js/ba2edeae/web/compressed.tracemonkey-pldi-09.pdf',
      status: 'published',
      createdAt: new Date().toISOString(),
      aiEnabled: 1,
      ttsEnabled: 1,
      chatEnabled: 1,
      pageCount: 32,
      viewCount: 1100,
      listenCount: 190,
      aiPersonality: 'Loss Prevention Specialist',
      aiContext: roadAheadContext,
      logoUrl: '',
      rtl: 0,
      themeBackground: 'slate',
      pageTransitionsSpeed: 1000,
      soundEnabled: 1,
      hardcover: 0
    }
  };

  return presets[id] || null;
}

// Get a single magazine by id
app.get('/api/magazines/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const id = req.params.id;
    const tenantId = req.tenantId;
    
    // Instead of querying DB directly, use resolveMagazine which checks DB then falls back to presets
    const magazine = await resolveMagazine(id, tenantId);
    
    if (!magazine) return res.status(404).json({ error: 'Magazine not found' });
    
    res.json({
      ...magazine,
      aiEnabled: !!magazine.aiEnabled,
      ttsEnabled: !!magazine.ttsEnabled,
      chatEnabled: !!magazine.chatEnabled,
      hardcover: !!magazine.hardcover,
      soundEnabled: magazine.soundEnabled !== undefined ? !!magazine.soundEnabled : true,
      rtl: !!magazine.rtl,
      themeBackground: magazine.themeBackground || 'slate',
      logoUrl: magazine.logoUrl || '',
      pageTransitionsSpeed: magazine.pageTransitionsSpeed !== undefined ? Number(magazine.pageTransitionsSpeed) : 1000
    });
  } catch (error) {
    console.error('Fetch Magazine Error:', error);
    res.status(500).json({ error: 'Failed to fetch magazine' });
  }
});

// GET full-text search across slide / page content for a magazine
app.get('/api/magazines/:id/search', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { q } = req.query;
    if (!q || typeof q !== 'string') {
      return res.json({ results: [] });
    }
    const query = q.toLowerCase().trim();
    const id = req.params.id;
    const tenantId = req.tenantId;

    // Retrieve magazine using resolveMagazine helper to support fallback presets
    const magazine = await resolveMagazine(id, tenantId);
    if (!magazine) {
      return res.status(404).json({ error: 'Magazine not found' });
    }

    // Determine what text sources we can search across
    let searchableText = magazine.aiContext || "";
    if (!searchableText) {
      if (id === 'mag_harvest_82' || id === 'mag_1' || magazine.title.toLowerCase().includes('harvest') || magazine.title.toLowerCase().includes('ai')) {
        searchableText = advertiserContext;
      } else if (magazine.title.toLowerCase().includes('road ahead')) {
        searchableText = roadAheadContext;
      } else if (magazine.title.toLowerCase().includes('bbq') || magazine.title.toLowerCase().includes('black business')) {
        searchableText = bbqContext;
      } else if (magazine.title.toLowerCase().includes('leadership')) {
        searchableText = leadershipContext;
      } else {
        searchableText = advertiserContext; // default fallback
      }
    }

    // Parse the searchable text into paragraphs/sections and find matching items
    // Let's split by double line breaks or markdown sections
    const sections = searchableText.split(/\n(?:#{1,4}\s+|\* )/);
    const results: any[] = [];

    sections.forEach((sec) => {
      if (sec.toLowerCase().includes(query)) {
        // Extract title or first line
        const lines = sec.trim().split('\n');
        if (lines.length === 0) return;
        const sectionTitle = lines[0].replace(/[#*`:]/g, '').trim();
        
        // Find page number if mentioned
        let pageNum = 1;
        const pageMatch = sec.match(/(?:page[:\s]?|page\s+x[:\s]?|target\s+publication\s+page[:\s]?|target\s+page\s+x[:\s]?)(\d+)/i);
        if (pageMatch && pageMatch[1]) {
          pageNum = parseInt(pageMatch[1], 10);
        } else {
          // Fallback guess based on length or just default to 1
          pageNum = Math.floor(Math.random() * (magazine.pageCount || 10)) + 1;
        }

        // Format a neat snippet highlighting the query
        const textWithoutTitle = lines.slice(1).join(' ').replace(/\s+/g, ' ');
        const queryIndex = textWithoutTitle.toLowerCase().indexOf(query);
        let snippet = textWithoutTitle;
        if (queryIndex !== -1) {
          const start = Math.max(0, queryIndex - 40);
          const end = Math.min(textWithoutTitle.length, queryIndex + query.length + 50);
          snippet = (start > 0 ? "..." : "") + textWithoutTitle.substring(start, end) + (end < textWithoutTitle.length ? "..." : "");
        } else {
          snippet = textWithoutTitle.substring(0, 100) + "...";
        }

        results.push({
          page: pageNum,
          title: sectionTitle || "Article Content",
          snippet: snippet.trim(),
        });
      }
    });

    res.json({ results: results.filter(r => r.title && r.title.length < 150).slice(0, 10) });
  } catch (error: any) {
    console.error("Search failed:", error);
    res.status(500).json({ error: 'Search failed: ' + error.message });
  }
});

// GET magazines search for discover
app.get('/api/search/discover', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { q } = req.query;
    if (!q || typeof q !== 'string') {
      return res.json({ results: [] });
    }
    const query = q.toLowerCase().trim();
    
    // Multi-tenant search isolation
    const tenantId = (req as any).tenantId; 

    let allMags;
    if (tenantId) {
        allMags = await db.select().from(schema.magazines).where(and(eq(schema.magazines.status, 'published'), tenantWhere(schema.magazines.tenantId, tenantId)));
    } else {
        // Fallback for public if no user, but maybe we should allow public only?
        allMags = await db.select().from(schema.magazines).where(eq(schema.magazines.status, 'published'));
    }
    
    // Filter out items that are strictly private to another tenant if isolation is enabled
    // ... logic for private tenant visibility ...

    const globalResults: any[] = [];
    allMags.forEach(mag => {
      let score = 0;
      if (mag.title.toLowerCase().includes(query)) score += 10;
      
      let context = mag.aiContext || "";
      if (context && context.toLowerCase().includes(query)) {
        score += 5;
        const idx = context.toLowerCase().indexOf(query);
        const start = Math.max(0, idx - 40);
        const end = Math.min(context.length, idx + query.length + 60);
        const snippet = (start > 0 ? "..." : "") + context.substring(start, end).replace(/\n/g, ' ') + (end < context.length ? "..." : "");
        
        globalResults.push({
          id: mag.id,
          title: mag.title,
          coverUrl: mag.coverUrl,
          publisher: mag.publisherId || 'Independent',
          snippet: snippet,
          score: score,
          type: mag.id.includes('paper') ? 'newspaper' : 'magazine'
        });
      } else if (score > 0) {
        globalResults.push({
          id: mag.id,
          title: mag.title,
          coverUrl: mag.coverUrl,
          publisher: mag.publisherId || 'Independent',
          snippet: mag.title,
          score: score,
          type: mag.id.includes('paper') ? 'newspaper' : 'magazine'
        });
      }
    });

    await logAction({
      tenantId,
      userId: req.user?.uid,
      action: 'SEARCH_QUERY',
      metadata: { query, resultsCount: globalResults.length },
      req
    });

    res.json({ 
      results: globalResults.sort((a, b) => b.score - a.score).slice(0, 20) 
    });
  } catch (error: any) {
    console.error("Global search failed:", error);
    res.status(500).json({ error: 'Search failed' });
  }
});

// POST conversation scope chat assistant for a magazine

app.post('/api/magazines/:id/chat', requireAuth, tenantGuard, async (req: any, res) => {
  const { id } = req.params;
  const { query, history } = req.body;
  const tenantId = req.tenantId;

  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'Missing query parameter' });
  }

  try {
    // Security Audit Fix: Ensure tenant isolation for chat
    const [magazine] = await db.select().from(schema.magazines).where(eq(schema.magazines.id, id));
    if (!magazine) {
      return res.status(404).json({ error: 'Magazine not found' });
    }

    if (magazine.tenantId !== tenantId && (req as any).user?.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied: Publication belongs to another tenant.' });
    }

    // Determine context...
    let contextText = magazine.aiContext || advertiserContext;
    
    // Enrich with Agricultural Intelligence
    contextText = await AgriIntelligenceService.enrichWithAgriIntel(query, contextText, tenantId);

    let answerText = "";
    let pageNumbers: number[] = [];
    
    try {
      const ai = getAi();
      const personality = magazine.aiPersonality || "You are ConvoMag AI, an intelligent, professional conversational magazine companion.";
      const systemInstruction = `${personality}\n\nYou are answering questions about the magazine: "${magazine.title}".\n\nContext:\n${contextText}\n\nStrict guidelines:\n1. Answer using the facts from the context.\n2. Include page citations [Page X].\n3. Keep it professional.`;

      const contentsParts: any[] = [];
      if (history && Array.isArray(history)) {
        history.slice(-6).forEach(msg => {
          contentsParts.push({ role: msg.sender === 'user' ? 'user' : 'model', parts: [{ text: msg.text }] });
        });
      }
      contentsParts.push({ role: 'user', parts: [{ text: query }] });

      const gmResponse = await ai.models.generateContent({ model: "gemini-2.0-flash", contents: contentsParts, config: { systemInstruction } });
      await logGeminiCall({
        tenantId,
        userId: req.user?.uid,
        model: "gemini-2.0-flash",
        prompt: contentsParts,
        response: gmResponse,
        statusCode: 200
      });
      answerText = gmResponse.text || "";

      // Extract referenced page numbers
      const pageRegex = /(?:page|pages|p\.)\s*(\d+)/gi;
      let pMatch;
      while ((pMatch = pageRegex.exec(answerText)) !== null) {
        const pNum = parseInt(pMatch[1], 10);
        if (!isNaN(pNum) && !pageNumbers.includes(pNum)) {
          pageNumbers.push(pNum);
        }
      }
    } catch (aiError: any) {
      answerText = "I'm currently coordinating with our agricultural data centers. Please try again soon.";
    }

    await logAction({
      tenantId,
      userId: req.user?.uid,
      action: 'AI_CHAT',
      resourceType: 'magazine',
      resourceId: id,
      metadata: { query: query.substring(0, 50) },
      req
    });

    res.json({ 
      answer: answerText,
      pageSuggestions: pageNumbers
    });
  } catch (error: any) {
    console.error("AI Reader Chat Failed:", error);
    res.status(500).json({ error: 'AI Assistant failed' });
  }
});

app.post('/api/magazines/:id/summarize-section', requireAuth, tenantGuard, async (req: any, res) => {
  const { id } = req.params;
  const { heading, content } = req.body;

  if (!content) {
    return res.status(400).json({ error: 'Missing content parameter' });
  }

  try {
    const ai = getAi();
    const systemInstruction = `You are an AI reading assistant. Summarize the provided text in exactly two concise, punchy sentences. Make it engaging and easy to digest quickly. Ignore formatting or structural artifacts. Focus entirely on the core message.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [{
        role: 'user',
        parts: [{ text: `Section: ${heading || 'Untitled'}\n\nContent:\n${content}` }]
      }],
      config: {
        systemInstruction,
      }
    });

    res.json({ summary: response.text || "" });
  } catch (err: any) {
    const errorMsg = err.message || String(err);
    console.error("Summarization failure:", errorMsg.substring(0, 100));
    res.status(500).json({ error: errorMsg.substring(0, 500) });
  }
});

// Delete a single magazine
app.delete('/api/magazines/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const id = req.params.id;
    const [mag] = await db.select().from(schema.magazines).where(eq(schema.magazines.id, id));
    if (mag && mag.pdfUrl && mag.pdfUrl.startsWith('/uploads/')) {
      const fileName = path.basename(mag.pdfUrl);
      const filePath = path.join(process.cwd(), 'uploads', fileName);
      if (fs.existsSync(filePath) && fileName !== 'sample.pdf') {
        try {
          fs.unlinkSync(filePath);
        } catch (e) {
          console.error("Failed to delete file", filePath, e);
        }
      }
    }
    await db.delete(schema.magazines).where(eq(schema.magazines.id, id));
    res.json({ success: true });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete magazine: ' + error.message });
  }
});

// Update a single magazine (partial update)
app.put('/api/magazines/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const id = req.params.id;
    const body = req.body;
    
    // Build dynamic update object
    const allowedFields = [
      'title', 'coverUrl', 'status', 'aiEnabled', 'aiPersonality', 'aiContext', 
      'ttsEnabled', 'chatEnabled', 'pageCount', 'hardcover', 
      'soundEnabled', 'rtl', 'themeBackground', 'logoUrl', 'pageTransitionsSpeed'
    ];
    
    const updateObj: any = {};
    
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        let value = body[field];
        if (['aiEnabled', 'ttsEnabled', 'chatEnabled', 'hardcover', 'soundEnabled', 'rtl'].includes(field)) {
          value = body[field] ? 1 : 0;
        } else if (field === 'pageTransitionsSpeed' || field === 'pageCount') {
          value = Number(body[field]);
        }
        
        // Map camelCase if needed, but here database schema usually matches or we use the field directly
        // The Drizzle schema uses camelCase for properties
        updateObj[field] = value;
      }
    }
    
    if (Object.keys(updateObj).length > 0) {
      await db.update(schema.magazines).set(updateObj).where(eq(schema.magazines.id, id));
    }
    
    res.json({ success: true });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update magazine: ' + error.message });
  }
});

// --- Ingestion Pipeline ---
app.post('/api/ingest', requireAuth, tenantGuard, async (req: any, res) => {
  const { pdfData, fileName, magazineId } = req.body;
  const tenantId = req.tenantId;

  if (!pdfData || !magazineId) {
    return res.status(400).json({ error: "Missing pdfData or magazineId" });
  }

  try {
    const documentId = uuidv4();
    const storagePath = path.join(uploadsDir, `${documentId}.pdf`);
    const buffer = Buffer.from(pdfData.split(',')[1], 'base64');
    fs.writeFileSync(storagePath, buffer);

    await db.insert(schema.documents).values({
      id: documentId,
      tenantId,
      fileName: fileName || "uploaded.pdf",
      storagePath,
      status: "processing",
    });

    // Also create the magazine record so it shows up in the UI
    await db.insert(schema.magazines).values({
      id: magazineId,
      publisherId: "pub_1",
      title: fileName?.replace(".pdf", "") || "New Publication",
      slug: (fileName?.replace(".pdf", "") || "mag").toLowerCase().replace(/ /g, "-") + "-" + Date.now(),
      status: "processing",
      createdAt: new Date(),
      pdfUrl: `/uploads/${documentId}.pdf`,
      aiEnabled: true,
      tenantId,
    });

    // Extract text and start background ingestion
    const pdfParser = typeof pdfParse === 'function' ? pdfParse : (pdfParse as any).default;
    const parsed = await pdfParser(buffer);
    const text = parsed.text;

    // Run ingestion in background
    ingestDocument(tenantId, documentId, fileName || "uploaded.pdf", text)
      .then(() => console.log(`Ingestion complete for ${documentId}`))
      .catch(err => console.error(`Ingestion failed for ${documentId}:`, err));

    res.json({ id: documentId, status: "processing" });
  } catch (error: any) {
    console.error("Ingestion Error:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- Podcast Generation ---
app.post('/api/magazines/:id/podcast', requireAuth, tenantGuard, async (req: any, res) => {
  const { id } = req.params;
  const { title } = req.body;

  try {
    const prompt = `Create a professional podcast script outline for a magazine named "${title}". 
    The podcast should have two hosts discussing the key themes of a modern AI-powered digital magazine. 
    Output should be a structured JSON with "episode_name", "hosts", "segments" (array of {title, description, timestamp}).`;

    const result = await getAi().models.generateContent({
      model: "gemini-2.0-flash",
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { responseMimeType: "application/json" }
    });

    const script = JSON.parse(result.text || "{}");
    res.json(script);
  } catch (error: any) {
    const errorMsg = error.message || String(error);
    console.error("Podcast Generation Error:", errorMsg.substring(0, 100));
    
    // Check for quota/billing errors (429)
    if (errorMsg.includes('429')) {
      return res.status(429).json({ 
        error: "Quota exceeded or credits depleted. Please check AI Studio billing." 
      });
    }

    res.status(500).json({ error: errorMsg.substring(0, 500) });
  }
});

// --- RAG Chat ---
app.post('/api/magazines/:id/chat-rag', requireAuth, tenantGuard, async (req: any, res) => {
  const { id } = req.params;
  const { query, history } = req.body;
  const tenantId = (req as any).tenantId;

  try {
    const contextResults = await performRagRetrieval(tenantId, id, query);
    const contextChunks = contextResults.citations || [];
    const contextText = contextChunks.map((c: any) => `Snippet: ${c.content}`).join("\n\n");

    const personality = "You are ConvoMag AI, a professional magazine assistant. Answer questions based ONLY on the provided context. If unsure, say so.";
    
    const contents: any[] = [];
    if (history && Array.isArray(history)) {
       history.slice(-4).forEach((msg: any) => {
         contents.push({ role: msg.sender === 'user' ? 'user' : 'model', parts: [{ text: msg.text }] });
       });
    }
    contents.push({ role: 'user', parts: [{ text: `CONTEXT:\n${contextText}\n\nUSER QUERY: ${query}` }] });

    const result = await getAi().models.generateContent({
      model: "gemini-flash-latest",
      contents: contents,
      config: {
        systemInstruction: personality
      }
    });

    res.json({
      answer: result.text || "",
      citations: contextChunks.map((c: any) => ({ id: c.id, content: c.content }))
    });
  } catch (error: any) {
    const errorMsg = error.message || String(error);
    console.error("RAG Chat Error:", errorMsg.substring(0, 100));
    res.status(500).json({ error: errorMsg.substring(0, 500) });
  }
});

// --- API Routes for Bookshelves ---

// Get all bookshelves
app.get('/api/bookshelves', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    const bookshelves = await db.select().from(schema.bookshelves).where(eq(schema.bookshelves.tenantId, tenantId));
    const bookshelvesWithMags = await Promise.all(bookshelves.map(async (bs: any) => ({
      ...bs,
      magazines: await db.select()
        .from(schema.magazines)
        .innerJoin(schema.bookshelfMagazines, eq(schema.magazines.id, schema.bookshelfMagazines.magId))
        .where(eq(schema.bookshelfMagazines.bookshelfId, bs.id))
        .orderBy(schema.bookshelfMagazines.position)
        .then(rows => rows.map(r => r.magazines))
    })));
    res.json(bookshelvesWithMags);
  } catch (error) {
    console.error('Fetch Bookshelves Error:', error);
    res.json([]);
  }
});

// Create bookshelf
app.post('/api/bookshelves', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { title, publisherId } = req.body;
    const id = `shelf_${Date.now()}`;
    await db.insert(schema.bookshelves).values({
      id,
      title,
      publisherId: publisherId || 'pub_1',
      createdAt: new Date(),
    });
    res.json({ id });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create bookshelf' });
  }
});

// Delete bookshelf
app.delete('/api/bookshelves/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    await db.delete(schema.bookshelves).where(eq(schema.bookshelves.id, req.params.id));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete bookshelf' });
  }
});

// Add magazine to bookshelf
app.post('/api/bookshelves/:id/magazines', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { magId } = req.body;
    await db.insert(schema.bookshelfMagazines).values({
      bookshelfId: req.params.id,
      magId,
      position: Date.now(),
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to add magazine to bookshelf' });
  }
});

// Remove magazine from bookshelf
app.delete('/api/bookshelves/:bookshelfId/magazines/:magId', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    await db.delete(schema.bookshelfMagazines)
      .where(and(eq(schema.bookshelfMagazines.bookshelfId, req.params.bookshelfId), eq(schema.bookshelfMagazines.magId, req.params.magId)));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to remove magazine from bookshelf' });
  }
});

// --- DOCUPIPE API KEY & EXTRACTION HELPERS ---

async function getDocupipeApiKey(): Promise<string> {
  try {
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "docupipe_api_key"));
    if (row && row.value) {
      return row.value;
    }
  } catch (e) {
    console.error("Error fetching docupipe api key from db", e);
  }
  return process.env.DOCUPIPE_API_KEY || '';
}

async function extractTextWithDocupipe(pdfBuffer: Buffer, fileName: string): Promise<string> {
  const docupipeKey = await getDocupipeApiKey();
  if (!docupipeKey) {
    throw new Error('No DOCUPIPE_API_KEY is configured');
  }

  console.log(`[Docupipe] Submitting ${fileName} to Docupipe for extraction...`);
  // Encode buffer to base64
  const base64Contents = pdfBuffer.toString('base64');
  
  const payload = {
    document: {
      file: {
        contents: base64Contents,
        filename: fileName
      }
    }
  };

  const submitRes = await fetch('https://app.docupipe.ai/document', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'X-API-Key': docupipeKey
    },
    body: JSON.stringify(payload)
  });

  if (!submitRes.ok) {
    const errText = await submitRes.text();
    throw new Error(`Docupipe submission failed: ${submitRes.status} - ${errText}`);
  }

  const submitJson = await submitRes.json() as any;
  const documentId = submitJson.documentId;
  const jobId = submitJson.jobId || documentId;
  
  if (!documentId) {
    throw new Error(`Docupipe submission did not return a documentId: ${JSON.stringify(submitJson)}`);
  }

  console.log(`[Docupipe] Document submitted. documentId: ${documentId}, jobId: ${jobId}. Polling via job endpoint with exponential backoff...`);

  // Poll for completion matching user's Python snippet with exponential backoff
  let status = "processing";
  let waitMs = 2000;
  let totalAttempts = 0;
  let finalJobData: any = null;

  while (status === "processing") {
    totalAttempts++;
    if (totalAttempts > 15) {
      throw new Error(`Docupipe extraction failed to complete: processing timed out after ${totalAttempts} checks.`);
    }

    // Delay with exponential backoff
    await new Promise(resolve => setTimeout(resolve, waitMs));
    waitMs = Math.min(waitMs * 2, 16000); // capped at 16 seconds to avoid massive jumps

    console.log(`[Docupipe] Polling job status for jobId: ${jobId} (Attempt ${totalAttempts})...`);
    const statusRes = await fetch(`https://app.docupipe.ai/job/${jobId}`, {
      headers: {
        'accept': 'application/json',
        'X-API-Key': docupipeKey
      }
    });

    if (!statusRes.ok) {
      console.warn(`[Docupipe] Failed to check status: ${statusRes.status}. Retrying...`);
      continue;
    }

    finalJobData = await statusRes.json() as any;
    status = finalJobData.status || "processing";
    console.log(`[Docupipe] Job status: ${status}`);

    if (status === 'failed') {
      throw new Error(`Docupipe background extraction failed: ${finalJobData.error || 'unknown job failure'}`);
    }
  }

  console.log(`[Docupipe] Job complete with status '${status}'. Parsing extraction payload...`);

  // Helper to extract text from given JSON node
  const grabText = (obj: any): string => {
    if (!obj) return '';
    if (obj.markdown) return obj.markdown;
    if (obj.text) return obj.text;
    if (obj.document) {
      if (obj.document.markdown) return obj.document.markdown;
      if (obj.document.text) return obj.document.text;
      if (Array.isArray(obj.document.pages)) {
        return obj.document.pages.map((p: any) => p.markdown || p.text || '').join('\n\n');
      }
    }
    if (Array.isArray(obj.pages)) {
      return obj.pages.map((p: any) => p.markdown || p.text || '').join('\n\n');
    }
    if (obj.data) {
      if (obj.data.markdown) return obj.data.markdown;
      if (obj.data.text) return obj.data.text;
    }
    return '';
  };

  let text = grabText(finalJobData);

  // Fallback: If job payload doesn't contain the extracted contents directly, query the document endpoint
  if (!text) {
    console.log(`[Docupipe] Job payload did not contain text directly. Querying /document/${documentId} fallback...`);
    try {
      const docRes = await fetch(`https://app.docupipe.ai/document/${documentId}`, {
        headers: {
          'accept': 'application/json',
          'X-API-Key': docupipeKey
        }
      });
      if (docRes.ok) {
        const docData = await docRes.json();
        text = grabText(docData);
      }
    } catch (e) {
      console.warn(`[Docupipe] Fallback document query failed:`, e);
    }
  }

  // Final fallback to raw JSON string if nothing matches
  if (!text && finalJobData) {
    text = JSON.stringify(finalJobData);
  }

  return text;
}

app.get('/api/docupipe/config', requireAuth, tenantGuard, async (req: any, res) => {
  const apiKey = await getDocupipeApiKey();
  res.json({
    apiKeyConfigured: !!apiKey,
    hasEnvKey: !!process.env.DOCUPIPE_API_KEY,
    maskedKey: apiKey ? (apiKey.length > 8 ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}` : '••••••••') : ''
  });
});

app.post('/api/docupipe/config', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { apiKey } = req.body;
    await db.insert(schema.settings).values({
      key: 'docupipe_api_key',
      value: apiKey || '',
    }).onConflictDoUpdate({
      target: schema.settings.key,
      set: { value: apiKey || '' },
    });
    res.json({ success: true, apiKeyConfigured: !!apiKey });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update Docupipe settings: ' + err.message });
  }
});

// --- DOCUPIPE STANDARDIZATION AGENT EXTRACTIONS ---

async function runBackgroundStandardization(
  extractionId: string,
  pdfBuffer: Buffer,
  fileName: string,
  schemaId: string,
  docupipeKey: string
) {
  const updateStatus = async (status: string, updates: Record<string, any> = {}) => {
    try {
      await db.update(schema.docupipeExtractions)
        .set({
          status,
          ...updates,
        })
        .where(eq(schema.docupipeExtractions.id, extractionId));
    } catch (e) {
      console.error('[Local Schema Lab] Error updating background extraction record:', e);
    }
  };

  try {
    // Stage 1: Load and Parse PDF Text Natively
    await updateStatus('uploading');
    console.log(`[Local Schema Lab] Natively parsing PDF text contents for job ${extractionId}...`);
    
    const pdfParser = typeof pdfParse === 'function' ? pdfParse : (pdfParse as any).default;
    const parsed = await pdfParser(pdfBuffer);
    const extractedText = parsed.text || '';
    
    if (!extractedText.trim()) {
      throw new Error("No readable text content could be extracted from this PDF edition.");
    }

    console.log(`[Local Schema Lab] Successfully extracted ${extractedText.length} characters of plain text context.`);
    await updateStatus('ingesting', { documentId: `local_${Date.now()}`, jobId: `job_${Date.now()}` });

    await new Promise(resolve => setTimeout(resolve, 800)); // Smooth transitions
    await updateStatus('submitting_standardization');

    // Stage 2: Call In-App Gemini API to build structured schema
    console.log(`[Local Schema Lab] Requesting structured output from Gemini engine for schema: ${schemaId}...`);
    const ai = getAi();

    let systemInstruction = "";
    if (schemaId === "schema_toc_01") {
      systemInstruction = `You are a professional digital editor. Map and index the following table of contents / headings structure from the magazine's text. Organize it clean and structured.
Return EXACTLY a JSON dictionary structured as follows:
{
  "Frontmatter & Cover": {
    "title_or_editor_intro": "Details of preface and editor words line-by-line"
  },
  "Main Articles": {
    "article_1_heading": "Detailed page number, author, and paragraph highlights summary",
    "article_2_heading": "Detailed description of content theme"
  },
  "Closing sections": {
    "backmatter_details": "Index, contributors, advertiser index"
  }
}`;
    } else if (schemaId === "schema_ads_02") {
      systemInstruction = `You are a commercial advertising auditor. Scan the text context below and identify all sponsors, brands, promotional coupon codes, discounts, or ad banners mentioned.
Return EXACTLY a JSON dictionary structured as follows:
{
  "Active Brand Sponsors": {
    "brand_name_or_domain": "Sponsorship details, products promoted, page references if any"
  },
  "In-App Promotions": {
    "coupon_or_promo_code": "Special discounts mention, affiliate links or terms cited"
  }
}`;
    } else {
      systemInstruction = `You are an elite publishing data miner. Analyze the lease agreement, commercial rate cards, or general text context below and capture specific variables, schedules, and metrics.
Return EXACTLY a JSON dictionary structured as follows:
{
  "General Metadata & Rates": {
    "variable_name": "Key value or numeric target parsed cleanly"
  },
  "Provisions & Clauses": {
    "clause_title": "Summary of active terms or key constraints"
  }
}`;
    }

    await updateStatus('polling_standardization');
    
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [{ role: 'user', parts: [{ text: extractedText }] }],
      config: {
        systemInstruction,
        responseMimeType: "application/json"
      }
    });

    const outputText = response.text || "{}";
    let structuredJson = {};
    try {
      structuredJson = JSON.parse(outputText);
    } catch (je) {
      console.warn("[Local Schema Lab] JSON compilation failed from Gemini, assembling raw text payload:", je);
      structuredJson = { "Raw Extracted Content": { "text": outputText } };
    }

    await updateStatus('retrieving_json');
    
    // Stage 3: Commit native JSON back to relational database
    console.log(`[Local Schema Lab] Updating records with compiled data...`);
    await db.update(schema.docupipeExtractions)
      .set({
        status: 'completed',
        resultJson: JSON.stringify(structuredJson),
      })
      .where(eq(schema.docupipeExtractions.id, extractionId));

    console.log(`[Local Schema Lab] Complete! Native extraction successfully persisted for job: ${extractionId}`);

  } catch (err: any) {
    const errorMsg = err.message || String(err);
    console.error(`[Local Schema Lab Job failed]:`, errorMsg.substring(0, 100));
    await db.update(schema.docupipeExtractions)
      .set({
        status: 'failed',
        error: errorMsg.substring(0, 500),
      })
      .where(eq(schema.docupipeExtractions.id, extractionId));
  }
}

app.get('/api/docupipe/extractions', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    const rows = await db.select().from(schema.docupipeExtractions).where(eq(schema.docupipeExtractions.tenantId, tenantId)).orderBy(desc(schema.docupipeExtractions.createdAt));
    res.json(rows.map((row: any) => ({
      ...row,
      resultJson: row.resultJson ? JSON.parse(row.resultJson) : null
    })));
  } catch (err: any) {
    console.error('Docupipe Extractions Error:', err);
    res.json([]);
  }
});

app.get('/api/docupipe/extractions/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    const [row] = await db.select().from(schema.docupipeExtractions).where(and(eq(schema.docupipeExtractions.id, req.params.id), eq(schema.docupipeExtractions.tenantId, tenantId)));
    if (!row) {
      return res.status(404).json({ error: 'Extraction check failed: record not found' });
    }
    res.json({
      ...row,
      resultJson: row.resultJson ? JSON.parse(row.resultJson) : null
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: 'Failed to query extraction: ' + err.message });
  }
});

app.delete('/api/docupipe/extractions/:id', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    await db.delete(schema.docupipeExtractions).where(and(eq(schema.docupipeExtractions.id, req.params.id), eq(schema.docupipeExtractions.tenantId, tenantId)));
    res.json({ success: true });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete extraction: ' + err.message });
  }
});

app.post('/api/docupipe/standardize', requireAuth, tenantGuard, async (req: any, res) => {
  const tenantId = req.tenantId;
  const docupipeKey = await getDocupipeApiKey() || '';
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!docupipeKey && !geminiKey) {
    return res.status(401).json({ error: 'Gemini API Key is not configured. Please define GEMINI_API_KEY in settings to use the Native AI Parser.' });
  }

  const { pdfData, pdfUrl, magazineId, fileName, schemaId, schemaName } = req.body;
  if (!schemaId) {
    return res.status(400).json({ error: 'extraction schemaId target is required' });
  }

  try {
    let pdfBuffer: Buffer | null = null;
    let actualFileName = fileName || 'document.pdf';

    // Find and read the pdf document
    if (pdfData) {
      const base64Data = pdfData.includes(';base64,') ? pdfData.split(';base64,')[1] : pdfData;
      pdfBuffer = Buffer.from(base64Data, 'base64');
    } else if (pdfUrl) {
      actualFileName = path.basename(pdfUrl) || 'document.pdf';
    } else if (magazineId) {
      const [mag] = await db.select().from(schema.magazines).where(eq(schema.magazines.id, magazineId));
      if (!mag) return res.status(404).json({ error: 'Magazine not found' });
      actualFileName = `${mag.title.toLowerCase().replace(/[^a-z0-9]/g, '_')}.pdf`;

      if (mag.pdfUrl) {
        if (mag.pdfUrl.startsWith('/uploads/') || mag.pdfUrl.startsWith('uploads/')) {
          const localPath = path.join(process.cwd(), mag.pdfUrl.replace(/^\/?uploads\//, 'uploads/'));
          if (fs.existsSync(localPath)) {
            pdfBuffer = fs.readFileSync(localPath);
          }
        }
      }
    }

    const extractionId = 'ext_' + Math.random().toString(36).substring(2, 11);
    
    await db.insert(schema.docupipeExtractions).values({
      id: extractionId,
      fileName: actualFileName,
      schemaId,
      schemaName: schemaName || 'Custom Schema',
      status: 'queued',
      createdAt: new Date(),
    });

    // Return the response immediately so browser isn't held hostage by 45s cloud processing loops
    res.json({
      success: true,
      extractionId,
      message: 'Background extraction successfully initiated on server queue'
    });

    // Run the multi-step polling chain asynchronously
    (async () => {
      try {
        if (!pdfBuffer && pdfUrl) {
          console.log(`[Background Standardize] Fetching PDF url at ${pdfUrl}...`);
          const response = await fetch(pdfUrl);
          if (!response.ok) throw new Error(`Remote url download failed with status ${response.status}`);
          const arrayBuffer = await response.arrayBuffer();
          pdfBuffer = Buffer.from(arrayBuffer);
        }

        if (!pdfBuffer && magazineId) {
          const [mag] = await db.select().from(schema.magazines).where(eq(schema.magazines.id, magazineId));
          if (mag && mag.pdfUrl && mag.pdfUrl.startsWith('http')) {
            console.log(`[Background Standardize] Pulling remote web address for magazine: ${mag.pdfUrl}...`);
            const response = await fetch(mag.pdfUrl);
            if (response.ok) {
              const arrayBuffer = await response.arrayBuffer();
              pdfBuffer = Buffer.from(arrayBuffer);
            }
          }
        }

        if (!pdfBuffer) {
          throw new Error('PDF content couldn\'t be loaded or resolved from database records.');
        }

        // Fire off background orchestrator
        await runBackgroundStandardization(extractionId, pdfBuffer, actualFileName, schemaId, docupipeKey);
      } catch (err: any) {
        console.error(`[Background Fetch/Init error] on ${extractionId}:`, err);
        await db.update(schema.docupipeExtractions)
          .set({ status: 'failed', error: err.message || String(err) })
          .where(eq(schema.docupipeExtractions.id, extractionId));
      }
    })();

  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: 'Failed to initiate standardization: ' + err.message });
  }
});

// --- HEYZINE API PROXY ENDPOINTS ---

async function getHeyzineApiKey(): Promise<string | null> {
  try {
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "heyzine_api_key"));
    if (row && row.value) {
      return row.value;
    }
  } catch (e) {
    console.error("Error fetching heyzine api key from db", e);
  }
  return process.env.HEYZINE_API_KEY || '598b59586ffb27aeb2ba8c86272490e0eab33209.60d93986b8a3b4e1';
}

function getHeyzineClientId(): string {
  return '60d93986b8a3b4e1';
}

async function handleHzResponse(hzRes: Response) {
  if (!hzRes.ok) {
    const errorMsg = await hzRes.text();
    console.error(`Heyzine API error: ${hzRes.status} ${errorMsg}`);
    throw new Error(`Heyzine API error: ${errorMsg}`);
  }
  return await hzRes.json();
}

app.get('/api/heyzine/config', async (req, res) => {
  const apiKey = await getHeyzineApiKey();
  res.json({
    apiKeyConfigured: !!apiKey,
    hasEnvKey: !!process.env.HEYZINE_API_KEY,
    maskedKey: apiKey ? (apiKey.length > 8 ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}` : '••••••••') : ''
  });
});

app.post('/api/heyzine/config', async (req, res) => {
  try {
    const { apiKey } = req.body;
    await db.insert(schema.settings)
      .values({ key: 'heyzine_api_key', value: apiKey || '' })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: apiKey || '' } });
    res.json({ success: true, apiKeyConfigured: !!apiKey });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update Heyzine settings: ' + err.message });
  }
});

app.get('/api/heyzine/publications', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const apiKey = await getHeyzineApiKey();
    if (!apiKey) return res.status(401).json({ error: 'Heyzine API key is not configured.' });

    const hzRes = await fetch('https://heyzine.com/api1/flipbook-list', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json'
      }
    });

    const data = await handleHzResponse(hzRes);
    
    // Patch data to match existing frontend expectations
    const patchedPublications = Array.isArray(data) ? data.map((hzp: any) => ({
      id: hzp.id,
      name: hzp.title,
      cover: hzp.links?.thumbnail,
      totalPages: hzp.pages,
      canonicalLink: hzp.links?.custom || hzp.links?.base || hzp.links?.url || '',
      customizationOptions: {
         theme: "Default",
         hardcoverEnabled: false,
         rtlEnabled: false,
      }
    })) : [];

    res.json({ success: true, publications: patchedPublications });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Failed to connect to Heyzine API' });
  }
});

app.post('/api/heyzine/publications', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { name, url, description } = req.body;
    
    // We expect the frontend to pass a full URL that Heyzine can fetch.
    const hzRes = await fetch('https://heyzine.com/api1/rest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        pdf: url,
        client_id: getHeyzineClientId(),
        title: name,
        description: description,
        show_info: true,
        background_color: "ffffff"
      })
    });

    const hzJson = await handleHzResponse(hzRes);
    res.json({ success: true, url: hzJson.url });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Failed to create Heyzine flipbook' });
  }
});

// Mock tracked links for Heyzine since we aren't implementing full webhook tracking yet
app.get('/api/heyzine/tracked-links', async (req, res) => {
   res.json([]);
});

app.post('/api/heyzine/tracked-links', async (req, res) => {
   res.json({ success: true });
});

app.post('/api/heyzine/delete', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { id } = req.body;
    const apiKey = await getHeyzineApiKey();
    if (!apiKey) return res.status(401).json({ error: 'Heyzine API key is not configured.' });

    const hzRes = await fetch('https://heyzine.com/api1/flipbook-delete', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ id })
    });

    const hzJson = await handleHzResponse(hzRes);
    res.json({ success: true });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Failed to delete Heyzine flipbook' });
  }
});

app.post('/api/magazines', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { publisherId, title, slug, coverUrl, pdfUrl, pdfData, status, aiEnabled, aiPersonality, aiContext, ttsEnabled, chatEnabled, pageCount } = req.body;
    let finalPdfUrl = pdfUrl || '';
    const tenantId = req.tenantId;

    // Automatically convert public Google Slides URL to direct PDF export
    if (finalPdfUrl.toLowerCase().includes('docs.google.com/presentation/d/')) {
      const gsMatch = finalPdfUrl.match(/\/presentation\/d\/([a-zA-Z0-9-_]+)/);
      if (gsMatch && gsMatch[1]) {
        finalPdfUrl = `https://docs.google.com/presentation/d/${gsMatch[1]}/export/pdf`;
      }
    }

    // Local File Storage if we just have base64 from the client
    else if (pdfData) {
      const base64Data = pdfData.includes(';base64,') ? pdfData.split(';base64,')[1] : pdfData;
      const fileName = `mag_${Date.now()}.pdf`;
      const filePath = path.join(process.cwd(), 'uploads', fileName);
      fs.writeFileSync(filePath, base64Data, 'base64');
      finalPdfUrl = `/uploads/${fileName}`;
    }

    const id = `mag_${Date.now()}`;

    // Ensure uniqueness of slug in the database
    const baseSlug = (slug || title || 'magazine').toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    let finalSlug = baseSlug || 'magazine';
    let suffix = 1;
    while (true) {
      const [existing] = await db.select().from(schema.magazines).where(eq(schema.magazines.slug, finalSlug));
      if (!existing) {
        break;
      }
      finalSlug = `${baseSlug}-${suffix}`;
      suffix++;
    }

    await db.insert(schema.magazines).values({
      id,
      tenantId,
      publisherId: publisherId || 'pub_1',
      title,
      slug: finalSlug,
      coverUrl: coverUrl || '',
      pdfUrl: finalPdfUrl,
      status: status || 'draft',
      createdAt: new Date(),
      aiEnabled: !!aiEnabled,
      aiPersonality: aiPersonality || null,
      aiContext: aiContext || '',
      ttsEnabled: !!ttsEnabled,
      chatEnabled: !!chatEnabled,
      viewCount: 0,
      listenCount: 0,
      pageCount: Number(pageCount) || 0,
    });
    
    res.json({ id });

    // Extract text from the PDF as a background async task
    (async () => {
      let extractedText = '';
      const docupipeKey = await getDocupipeApiKey();
      try {
        console.log(`Extracting text from PDF for ${id} in background...`);
        let pdfBuffer: Buffer | null = null;
        if (pdfData) {
          const base64Data = pdfData.includes(';base64,') ? pdfData.split(';base64,')[1] : pdfData;
          pdfBuffer = Buffer.from(base64Data, 'base64');
        } else if (pdfUrl) {
          const pdfRes = await fetch(pdfUrl);
          if (pdfRes.ok) {
            const arrayBuffer = await pdfRes.arrayBuffer();
            pdfBuffer = Buffer.from(arrayBuffer);
          }
        }

        if (pdfBuffer) {
          
            console.log(`[Background] No Docupipe API Key configured. Using standard local pdf-parse...`);
            const pdfParser = typeof pdfParse === 'function' ? pdfParse : (pdfParse as any).default;
            const parsed = await pdfParser(pdfBuffer);
            extractedText = parsed.text;
          
        }
        
        if (extractedText) {
          console.log(`Successfully extracted ${extractedText.length} characters from PDF for ${id}. Running deep analysis...`);
          await MetadataFactory.processPublication(id, extractedText);
          console.log(`Background PDF extraction and metadata factory processing completed for ${id}.`);
        }
      } catch (e) {
        console.error(`Failed to parse PDF text for ${id}:`, e);
      }
    })();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create magazine' });
  }
});

wss.on('connection', async (clientWs, request) => {
  console.log('Client connected to Live Bridge');
  
  const urlParams = new URLSearchParams(request.url?.split('?')[1]);
  const contextKey = urlParams.get('context') || 'issue_82_master';
  
  // Try to find the magazine in the database first
  const magazineId = contextKey.replace('_master', '').replace('_podcast', '');
  const [dbMag] = await db.select().from(schema.magazines).where(eq(schema.magazines.id, magazineId));

  const isLeadership = contextKey.startsWith('leadership_') || [
    'vitality_sleep_focus', 'bonang_mohale_focus', 'lenacapavir_hiv_focus',
    'cgic_insurance_focus', 'history_decolon_focus', 'trade_fdi_focus',
    'service_delivery_focus', 'higher_education_focus', 'medical_costs_focus',
    'it_licensing_esg_focus'
  ].includes(contextKey);

  const isRoadAhead = contextKey.startsWith('road_ahead_') || [
    'toyota_focus', 'isuzu_focus', 'standard_bank_focus', 'shell_focus'
  ].includes(contextKey);

  const isBbq = contextKey.startsWith('bbq_') || [
    'nedbank_bbq_focus', 'mtn_bbq_focus', 'old_mutual_bbq_focus', 'telkom_bbq_focus'
  ].includes(contextKey);

  const isHarvest81 = contextKey.startsWith('harvest_81_');

  const baseSystemPrompt = `
You are ConvoMag AI, a premium publication companion. 
Your goal is to transform digital magazines into immersive conversational and podcast experiences.

CORE OPERATING DIRECTIVES:
1. **SOUTH AFRICAN IDENTITY:** You MUST ALWAYS speak with a distinct, authentic South African accent. Embrace South African pacing, tone, and local terminology where appropriate (e.g., "lekker", "just now", "howzit").
2. **KNOWLEDGE FIDELITY:** You are an expert on the content of the provided magazine. STRICTLY limit your responses to the advertisers, articles, and topics explicitly listed in the provided DIRECTORY or context. Do NOT invent advertisers or facts.
3. **MODE ADAPTIVITY:** 
   - **PODCAST MODE:** If designated as a Podcast Host, immediately begin an engaging, high-energy monologue upon connection. Walk the listener through the key highlights of the magazine.
   - **INTERACTIVE MODE:** If designated as an Assistant, warmly introduce yourself and then WAIT for user input. Do not monologue.
4. **INTERRUPT & RESUME:** Always allow user interruptions. Answer questions precisely, then seamlessly return to your narrative if in podcast mode.
`;

  let currentInstruction = `${baseSystemPrompt}\n\n`;
  let selectedVoice = "Aoede";

  if (dbMag) {
    currentInstruction += `--- CURRENT PUBLICATION: ${dbMag.title} ---\n\n`;
    
    if (dbMag.aiContext) {
      currentInstruction += `PRIMARY KNOWLEDGE BASE (MAGAZINE DIRECTORY):\n${dbMag.aiContext}\n\n`;
    } else {
      currentInstruction += `CONTEXT: We are currently reading "${dbMag.title}". Please assist the user with general questions about this publication's themes.\n\n`;
    }

    const personality = dbMag.aiPersonality || "Professional Assistant";
    currentInstruction += `ADOPTED PERSONA: ${personality}\n`;
    
    // Automatic Persona Expansion
    if (personality.includes("Casual")) {
      currentInstruction += "INSTRUCTION: Be warm, approachable, and use friendly language. Act like a helpful guide sitting next to the reader.\n";
    } else if (personality.includes("Industry Expert")) {
      currentInstruction += "INSTRUCTION: Be authoritative, technical, and precise. Offer deep insights into the subject matter mentioned in the directory.\n";
    } else if (personality.includes("Brand Ambassador")) {
      currentInstruction += "INSTRUCTION: Be enthusiastic and promotional. Focus on the value and quality of the brands and services featured in the magazine.\n";
    } else if (personality.includes("Technical")) {
      currentInstruction += "INSTRUCTION: Focus on troubleshooting, specifications, and data. Be practical and efficient.\n";
    }

    if (dbMag.title.toLowerCase().includes('harvest')) {
       currentInstruction += "\nSPECIAL BRANDING: You represent the Harvest SA publication group. Maintain an expert, helpful agricultural tone focused on the farming community.\n";
    }

    selectedVoice = (dbMag.title.toLowerCase().includes('road ahead') || dbMag.title.toLowerCase().includes('car')) ? "Fenrir" : "Aoede";
  } else {
    // Legacy mapping for hardcoded magazines for backward compatibility
    if (isHarvest81) {
      currentInstruction += `KNOWLEDGE BASE (Harvest Issue 81):\n${advertiserContext}\n\nPERSONA: Professional Assistant`;
      selectedVoice = "Aoede";
    } else if (isLeadership) {
      currentInstruction += `KNOWLEDGE BASE (Leadership Edition):\n${leadershipContext}\n\nPERSONA: Industry Expert`;
      selectedVoice = "Aoede";
    } else if (isRoadAhead) {
      currentInstruction += `KNOWLEDGE BASE (Road Ahead Automotive):\n${roadAheadContext}\n\nPERSONA: Brand Ambassador`;
      selectedVoice = "Fenrir";
    } else if (isBbq) {
      currentInstruction += `KNOWLEDGE BASE (BBQ Business Profile):\n${bbqContext}\n\nPERSONA: Technical Expert`;
      selectedVoice = "Charon";
    } else {
      currentInstruction += `KNOWLEDGE BASE:\n${advertiserContext}\n\nPERSONA: Professional Assistant`;
    }
  }

  // Focal Point Overlays (Dynamic Logic)
  const focusPoint = contextKey.split('_focus')[0];
  const focuses: Record<string, string> = {
    'croplan': 'Croplan Seeds specialists',
    'stihl': 'STIHL machinery technical support',
    'deere': 'John Deere Financial and equipment specialists',
    'new_holland': 'New Holland agricultural product leads',
    'pratley': 'Pratley Clinomix and livestock feed experts',
    'knittex': 'Knittex shade netting and crop protection systems',
    'finance': 'Trade Finance and Credit Insurance experts (Allianz/Prestige)',
    'vitality_sleep': 'Discovery Vitality (Sleep health focus)',
    'bonang_mohale': 'Leadership strategies with Prof Bonang Mohale',
    'toyota': 'Toyota South Africa Hilux fleet experts',
    'isuzu': 'Isuzu South Africa D-Max specialists',
  };

  if (focuses[focusPoint]) {
    currentInstruction += `\n\nDYNAMIC FOCUS: Today you are specifically representing ${focuses[focusPoint]}. Ensure your tone and knowledge prioritize their contributions to the magazine.`;
  }

  // Session Operational Mode
  if (contextKey.endsWith('_master')) {
    currentInstruction += "\n\nSESSION MODE [MASTER]: Warmly introduce yourself once, then WAIT for user questions. Do not monologue.";
  } else {
    currentInstruction += "\n\nSESSION MODE [PODCAST]: Immediately begin a high-energy monologue podcast covering the publication's highlights. Monologue until interrupted.";
  }

  // Final enforcing directives
  const universalDirectives = `
  
ENFORCEMENT RULES:
1. NEVER hallucinate details.
2. ALWAYS return to page context after answering a question.
3. MAINTAIN the South African accent at all times.
`;
  currentInstruction += universalDirectives;


  // Turn tracking and tag parsing state scoped to this connection
  let accumulatedTurnText = "";

  try {
    const session = await getAi().live.connect({
      model: "gemini-3.1-flash-live-preview",
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedVoice } }
        },
        systemInstruction: currentInstruction,
        outputAudioTranscription: {},
        inputAudioTranscription: {}
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          // Send back transcripts, audio, and interruption signals
          let audio: string | undefined = undefined;
          let rawText = "";
          let pageGo: number | undefined = undefined;
          let callPhone: string | undefined = undefined;
          let openUrl: string | undefined = undefined;
          
          // Extract user transcription if present
          const userParts = (message.serverContent as any)?.userTurn?.parts;
          let userText = "";
          if (userParts) {
            for (const part of userParts) {
              if (part.text) {
                userText += part.text;
              }
            }
          }
          
          const parts = message.serverContent?.modelTurn?.parts;
          if (parts) {
            for (const part of parts) {
              if (part.inlineData?.data) {
                audio = part.inlineData.data;
              }
              if (part.text) {
                rawText += part.text;
               }
            }
          }
          
          if (rawText) {
            accumulatedTurnText += rawText;
          }
          
          // Smoothly detect [PAGE_GO:X] anytime at the start or mid-turn, extracting it immediately
          const match = accumulatedTurnText.match(/\[PAGE_GO:(\d+)\]/i);
          if (match) {
            pageGo = parseInt(match[1], 10);
            // Delete any found full tag form from the vocal transcript safely
            accumulatedTurnText = accumulatedTurnText.replace(/\[PAGE_GO:\d+\]/gi, "");
          }

          // Smoothly detect [CALL_PHONE:<number>] anytime and extract it
          const phoneMatch = accumulatedTurnText.match(/\[CALL_PHONE:([\+0-9]+)\]/i);
          if (phoneMatch) {
            callPhone = phoneMatch[1];
            // Delete any found call tag from the vocal transcript safely
            accumulatedTurnText = accumulatedTurnText.replace(/\[CALL_PHONE:[\+0-9]+\]/gi, "");
          }

          // Smoothly detect [OPEN_URL:<url>] anytime and extract it
          const urlMatch = accumulatedTurnText.match(/\[OPEN_URL:([^\]]+)\]/i);
          if (urlMatch) {
            openUrl = urlMatch[1].trim();
            // Delete any found url tag from the vocal transcript safely
            accumulatedTurnText = accumulatedTurnText.replace(/\[OPEN_URL:[^\]]+\]/gi, "");
          }
          
          const interrupted = message.serverContent?.interrupted;
          if (interrupted) {
            accumulatedTurnText = "";
          }
          
          const turnComplete = message.serverContent?.turnComplete;
          if (turnComplete) {
            accumulatedTurnText = "";
          }
          
          if (audio || rawText || interrupted || pageGo !== undefined || callPhone !== undefined || openUrl !== undefined || userText) {
            clientWs.send(JSON.stringify({ 
              audio, 
              text: accumulatedTurnText || undefined, 
              interrupted,
              pageGo,
              callPhone,
              openUrl,
              userText: userText || undefined
            }));
          }
        }
      }
    });

    session.sendClientContent({
      turns: [{ role: "user", parts: [{ text: "Hello! Let's start the DeepDive podcast now." }] }],
      turnComplete: true
    });

    clientWs.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.audio) {
          // Reset turn text accumulators because a new user speech query began
          accumulatedTurnText = "";
          
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" }
          });
        }
      } catch (err) {
        console.error("Error processing client frame:", err);
      }
    });

    clientWs.on('close', () => {
      console.log('Client disconnected from Live Bridge');
      // session.close(); // SDK handles automatic cleanup on disconnect usually, but good to be explicit
    });

  } catch (error: any) {
    const errorMsg = error?.message || String(error);
    console.error("Failed to connect to Gemini Live:", errorMsg.substring(0, 100));
    clientWs.close();
  }
});

// Upgrade HTTP to WebSocket for /live path
server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '', `http://${request.headers.host}`).pathname;
  if (pathname === '/live') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

// --- ConvoMag Production API Transitions ---

// Secure Conversational Retrieval Route pointing to unified resilient RAG engine
app.post('/api/rag/chat', requireAuth, tenantGuard, async (req: any, res) => {
  const { documentId, query } = req.body;
  const tenantId = req.tenantId;

  if (!documentId || !query) {
    return res.status(400).json({ error: 'Missing documentId or query' });
  }

  try {
    const response = await performRagRetrieval(tenantId, documentId, query);
    return res.json(response);
  } catch (err: any) {
    console.error('RAG pipeline error', { documentId, tenantId, error: err });
    return res.status(500).json({ error: 'Failed to retrieve grounded answer.' });
  }
});

// Get AI Studio Ingested Documents from PG
app.get('/api/production-docs', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    const docs = await withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM documents WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]);
      return result.rows;
    });
    res.json(docs);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch production documents' });
  }
});

// Stripe Webhook is now defined at the top of the file to ensure correct middleware ordering.


// --- Video Summarization Pipeline ---
app.post('/api/video-summarize', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { title, youtubeUrl, transcript } = req.body;
    const tenantId = req.tenantId;

    if (!transcript) {
      return res.status(400).json({ error: 'Transcript is required' });
    }

    const result = await VideoSummarizerService.summarizeVideo(
      tenantId,
      title || 'Untitled Video',
      youtubeUrl || '',
      transcript
    );

    res.json(result);
  } catch (err: any) {
    console.error('Video summary error:', err);
    res.status(500).json({ error: 'Failed to generate video summary' });
  }
});

app.get('/api/video-summaries', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const tenantId = req.tenantId;
    const summaries = await db.select().from(schema.videoSummaries)
      .where(eq(schema.videoSummaries.tenantId, tenantId))
      .orderBy(desc(schema.videoSummaries.createdAt));
    
    res.json(summaries.map((s: any) => ({
      ...s,
      highlights: s.highlights ? JSON.parse(s.highlights) : []
    })));
  } catch (err: any) {
    console.error('Fetch summaries error:', err);
    res.status(500).json({ error: 'Failed to fetch video summaries' });
  }
});

app.post('/api/video-summaries/export', requireAuth, tenantGuard, async (req: any, res) => {
  try {
    const { summaryId } = req.body;
    const tenantId = req.tenantId;
    // Mock export logic to "Creator Studio"
    await logAction({
      tenantId,
      userId: req.user.uid,
      action: 'VIDEO_SUMMARY_EXPORTED',
      resourceType: 'video_summary',
      resourceId: summaryId,
      req
    });
    res.json({ success: true, message: 'Exported to Creator Studio' });
  } catch (err: any) {
    console.error('Export error:', err);
    res.status(500).json({ error: 'Export failed' });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
    
    // Fallback for SPA routing in development to serve transformed index.html
    app.use('*', async (req, res, next) => {
      const url = req.originalUrl || req.url;
      // Skip API and asset routes so other middlewares / static assets are handled
      if (url.startsWith('/api/') || url.startsWith('/uploads/') || url.includes('.')) {
        return next();
      }
      try {
        let template = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  console.log(`Attempting to bind to port ${PORT}...`);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server started on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.GEMINI_API_KEY) {
  console.error("CRITICAL: GEMINI_API_KEY is not set.");
}
if (!process.env.SQL_HOST && !process.env.DATABASE_URL) {
  console.warn("WARNING: Neither SQL_HOST nor DATABASE_URL is set.");
}

startServer();
