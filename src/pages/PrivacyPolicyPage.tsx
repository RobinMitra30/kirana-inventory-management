import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Store } from 'lucide-react';
import { Navbar } from '@/components/landing/Navbar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { usePageMeta } from '@/lib/usePageMeta';

const POLICY_SECTIONS = [
  {
    number: '1',
    title: 'Introduction and Scope',
    body: [
      'This Privacy Policy explains how Kirana Inventory Management ("Kirana Inventory", "we", "our", or "us"), operated by [Legal Entity Name / Operator Name], collects, uses, stores, and handles information when you visit our public website, contact support, or access our retail inventory management application.',
      'This policy applies to public website visitors, retail shop owners, managers, counter/billing staff, and platform administrators who use Kirana Inventory in India.',
    ],
  },
  {
    number: '2',
    title: 'Information Collected from Users',
    body: [
      'We collect only the information you actively provide or that is generated through your authorized use of the application:',
    ],
    bullets: [
      'Support & Contact Inquiries: If you email or contact our support channel directly, we collect the name, email address, and message details you choose to share.',
      'User Account Details: Name or display name, username or email address, assigned user role (such as OWNER, MANAGER, STAFF, or ADMIN), account status, and shop membership association.',
      'Technical Audit Context: Operational audit entries recording who created or updated records (user identifier, display name, role, and timestamp).',
    ],
  },
  {
    number: '3',
    title: 'Account and Authentication Information',
    body: [
      'Kirana Inventory uses Firebase Authentication to verify user identity and authorize access to shop workspaces. Depending on how your account is provisioned, you may sign in using:',
    ],
    bullets: [
      'Username and Password Sign-In: Usernames are mapped to an internal system identifier and authenticated through Firebase Authentication email/password verification. Account passwords are managed by Firebase Authentication and are not stored in plaintext in Firestore business collections.',
      'Google Sign-In (Google OAuth): Users choosing Google Sign-In authenticate through a Google OAuth popup, providing their Google UID, email address, and display name for profile and shop onboarding.',
      'API Session Verification: Authenticated requests to server endpoints transmit a Firebase ID token in the Authorization header so the server can verify identity, role, and assigned shop before returning data.',
    ],
  },
  {
    number: '4',
    title: 'Business, Inventory, Product, Supplier, and Transaction Data',
    body: [
      'Inside an authenticated store workspace, users store and manage operational retail records scoped to their shop identifier (shopId):',
    ],
    bullets: [
      'Shop Profile Information: Store name, phone number, optional store address, owner identifier, and onboarding timestamps.',
      'Product Catalog & Stock Records: Product names, SKUs, barcodes, categories, brands, units of measure, purchase and selling prices, GST/tax percentages, minimum/reorder stock thresholds, physical stock quantities, opening stock, stock adjustments, damage write-offs, and stock movement ledgers.',
      'Purchasing, Suppliers & Returns: Supplier names, contact details, lead times, minimum order quantities, product-supplier rate mappings, purchase orders (POs), goods receipt notes (GRNs), and purchase return records.',
      'POS Billing & Sales Records: Sales invoices, line items, quantities, discounts, GST/tax breakdowns, payment methods, imported sales history spreadsheets, and sales return records.',
      'File Imports & Exports: Excel (.xlsx) catalog or sales files uploaded for bulk import are parsed within the application to populate validated shop records, and PDF invoices, return notes, or Excel exports are generated on demand.',
    ],
  },
  {
    number: '5',
    title: 'How Information Is Used',
    body: [
      'Information collected and stored in Kirana Inventory is used strictly to deliver and support the platform features:',
    ],
    bullets: [
      'Authenticating user sessions, onboarding shops, and enforcing role-based and shop-scoped (tenant-isolated) access control.',
      'Managing product catalogs, tracking real-time physical stock, calculating deterministic reorder recommendations, and processing POs, GRNs, returns, and POS sales bills.',
      'Reviewing and responding to direct support or onboarding inquiries.',
      'Generating user-requested AI Assistant inventory explanations or Live Supplier Intelligence search results when explicitly triggered by an authorized user.',
      'Maintaining operational audit trails, backup exports, and service health monitoring.',
    ],
  },
  {
    number: '6',
    title: 'Data Storage and Security',
    body: [
      'Application data is stored in Google Cloud Firestore and processed through our Node.js/Express application server and Firebase infrastructure.',
      'Security controls implemented in the application include HTTPS/TLS transport encryption between your browser and Firebase/server endpoints, Firebase Authentication ID token verification, server-side role checks, and Cloud Firestore Security Rules enforcing authentication and shopId tenant isolation on retail collections.',
      'While we implement standard access controls and tenant scoping, no internet-based system can guarantee absolute security. Store owners and staff remain responsible for safeguarding their login credentials and device access.',
    ],
  },
  {
    number: '7',
    title: 'Third-Party Services and Integrations',
    body: [
      'Kirana Inventory relies on specific third-party service providers to deliver core and optional features:',
    ],
    bullets: [
      'Google Firebase (Authentication & Cloud Firestore): Provides user authentication, session management, and persistent cloud database storage.',
      'Google Sign-In (OAuth): Provides optional Google account authentication.',
      'Google Gemini API (@google/genai): When an authenticated shop user sends a message in the AI Inventory Assistant, the server sends a read-only summary of that shop’s authorized inventory, reorder status, purchase orders, and sales metrics to Google’s Gemini API solely to generate an explanation.',
      'Olostep Live Web Data API: When an authenticated user initiates Live Supplier Intelligence research for a product, product search attributes (such as product name, brand, SKU, category, unit, pack size, and optional city/location) are sent to Olostep to search public supplier web listings. Supplier mappings are saved to your shop only when an Owner or Manager approves them.',
      'Google Fonts: Used by the browser to load web typography (Playfair Display).',
    ],
  },
  {
    number: '8',
    title: 'Data Sharing and Disclosure',
    body: [
      'We do not sell, rent, or trade your personal information or retail store inventory data to third-party advertisers or data brokers.',
      'Data is accessible only to: (a) authorized team members belonging to the same shopId within role permissions, (b) platform administrators performing authorized support or backup administration, (c) the infrastructure and API service providers described in Section 7 solely to provide requested functionality, and (d) government, tax, or law enforcement authorities when required under applicable Indian law or valid legal process.',
    ],
  },
  {
    number: '9',
    title: 'Data Retention and Deletion',
    body: [
      'Shop, product, stock movement, purchase, sales, and audit records are retained in Cloud Firestore for as long as the store workspace remains active so that stock ledgers, invoice sequences, and accounting/audit histories remain accurate and consistent.',
      'To protect transactional integrity, Cloud Firestore Security Rules disallow direct deletion of shop documents, and operational workflows generally deactivate records (such as marking suppliers or products inactive) rather than erasing historical stock or billing ledgers. Platform administrators also maintain backup export capabilities for recovery.',
      'If you wish to request account closure, data export, or deletion of personal inquiry records (subject to statutory tax, GST, and accounting retention obligations in India), please contact us using the details in Section 14.',
    ],
  },
  {
    number: '10',
    title: 'User Rights and Account Control',
    body: [
      'Depending on your assigned shop role and applicable Indian data protection laws (including the Digital Personal Data Protection Act, 2023, where applicable), you may:',
    ],
    bullets: [
      'Access and update store, product, supplier, and staff profile information directly through the application workspace.',
      'Export operational data such as products, stock reports, purchase history, invoices, and return notes via Excel or PDF tools built into the application.',
      'Request correction, withdrawal of consent for future inquiry follow-up, or deletion review of personal details by contacting our privacy contact listed below.',
    ],
  },
  {
    number: '11',
    title: 'Cookies and Analytics',
    body: [
      'Kirana Inventory does not use third-party advertising cookies, behavioural tracking pixels, or Google Analytics.',
      'Firebase Authentication uses standard browser storage (such as IndexedDB and localStorage) to persist signed-in authentication sessions across page reloads. In addition, the web application uses minimal browser sessionStorage keys solely to recover gracefully if a lazy-loaded application module fails to fetch during a network interruption.',
    ],
  },
  {
    number: '12',
    title: "Children's Privacy",
    body: [
      'Kirana Inventory is a business-to-business retail inventory and billing platform intended for use by adults (18 years of age and older) operating or employed by retail businesses. We do not knowingly collect personal data from children under 18. If you believe a minor has provided personal information, please contact us so it can be reviewed and removed.',
    ],
  },
  {
    number: '13',
    title: 'Policy Updates',
    body: [
      'We may update this Privacy Policy periodically to reflect changes in application features, third-party integrations, or applicable legal requirements. Updates will be posted on this page with an updated "Last Updated" date.',
    ],
  },
  {
    number: '14',
    title: 'Contact Information for Privacy-Related Queries',
    body: [
      'If you have questions, data requests, or privacy grievances regarding Kirana Inventory, please reach out to:',
    ],
    bullets: [
      'Operator / Legal Entity: [Legal Entity Name / Operator Name]',
      'Privacy / Grievance Contact: [privacy@yourdomain.com] / [Grievance Officer Name, if applicable]',
      'Registered Office Address: [Registered Office Address, City, State, PIN Code, India]',
    ],
  },
];

export default function PrivacyPolicyPage() {
  usePageMeta(
    'Privacy Policy | Kirana Inventory Management',
    'Read the Kirana Inventory Management Privacy Policy detailing user information, Firebase authentication, shop inventory data, third-party integrations, and data controls.'
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return (
    <div className="min-h-screen bg-[#addfe2] bg-gradient-to-tr from-[#9cd4d9] via-[#bce3e6] to-[#def5f6] overflow-clip relative font-sans flex flex-col">
      <div className="absolute top-[-10%] right-[-10%] w-[55%] h-[55%] rounded-full bg-[#7ec5cb]/30 blur-[130px] pointer-events-none" />
      <div className="absolute bottom-[-15%] left-[-10%] w-[65%] h-[65%] rounded-full bg-[#8bc4cb]/25 blur-[140px] pointer-events-none" />

      <div className="relative z-10 flex-1 flex flex-col">
        <Navbar />

        <main className="flex-1 py-12 md:py-16 px-4 md:px-6">
          <div className="max-w-4xl mx-auto">
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
              <Link
                to="/"
                className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
              >
                <Button
                  variant="outline"
                  className="rounded-xl border-white/60 bg-white/75 hover:bg-white font-bold text-slate-800 shadow-sm"
                >
                  <ArrowLeft className="w-4 h-4 mr-2" /> Back to Home
                </Button>
              </Link>
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-800">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                Effective / Last Updated: December 3, 2026
              </span>
            </div>

            <Card className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/80 backdrop-blur-xl p-8 md:p-14">
              <header className="pb-8 mb-8 border-b border-slate-200/80">
                <p className="text-xs font-bold text-teal-700 uppercase tracking-widest mb-3">
                  Legal Documentation
                </p>
                <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight font-sans mb-4">
                  Privacy Policy
                </h1>
                <p className="text-base sm:text-lg text-slate-700 font-medium leading-relaxed">
                  How Kirana Inventory Management collects, processes, stores, and protects account, store, inventory, supplier, and inquiry information.
                </p>
              </header>

              <div className="space-y-8">
                {POLICY_SECTIONS.map((section) => (
                  <section key={section.number} className="space-y-3">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-sans">
                      {section.number}. {section.title}
                    </h2>
                    {section.body.map((paragraph, idx) => (
                      <p key={idx} className="text-slate-700 text-sm sm:text-base font-medium leading-relaxed">
                        {paragraph}
                      </p>
                    ))}
                    {section.bullets && (
                      <ul className="list-disc pl-6 space-y-2 text-slate-700 text-sm sm:text-base font-medium leading-relaxed">
                        {section.bullets.map((bullet, bIdx) => (
                          <li key={bIdx}>{bullet}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            </Card>
          </div>
        </main>

        <footer className="relative py-8 border-t border-teal-900/10 bg-white/40 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <Link to="/" className="flex items-center gap-2.5 text-slate-900 font-extrabold text-base">
              <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center text-white">
                <Store className="w-4 h-4" />
              </div>
              Kirana Inventory
            </Link>
            <div className="flex flex-wrap items-center gap-6 text-sm font-bold text-slate-600">
              <Link to="/" className="hover:text-teal-700">Home</Link>
              <Link to="/privacy-policy" className="text-teal-700">Privacy Policy</Link>
              <Link to="/terms" className="hover:text-teal-700">Terms of Service</Link>
              <Link to="/login" className="hover:text-teal-700">Login</Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
