import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, Store } from 'lucide-react';
import { Navbar } from '@/components/landing/Navbar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { usePageMeta } from '@/lib/usePageMeta';

const TERMS_SECTIONS = [
  {
    number: '1',
    title: 'Acceptance of Terms',
    body: [
      'These Terms and Conditions ("Terms") govern your access to and use of the Kirana Inventory Management web platform, landing website, and associated retail inventory workflows ("Service"), operated by [Legal Entity Name / Operator Name] ("we", "our", or "us").',
      'By accessing the website, creating or signing into a store account, or using any module of the Service, you confirm that you have read, understood, and agreed to be bound by these Terms. If you are accepting these Terms on behalf of a kirana store, proprietorship, partnership, or corporate entity, you represent that you have the authority to bind that business.',
    ],
  },
  {
    number: '2',
    title: 'Description of Kirana Inventory Services',
    body: [
      'Kirana Inventory provides cloud-hosted software tools designed for grocery stores, mini supermarkets, and general retail establishments to manage day-to-day inventory and procurement operations, including:',
    ],
    bullets: [
      'Product catalog management, barcode/SKU tracking, GST/tax configuration, and Excel bulk import.',
      'Real-time physical stock tracking, opening stock, manual stock adjustments, damage write-offs, and stock movement ledgers.',
      'Deterministic smart reorder recommendations calculated from recorded sales velocity, available stock, and supplier lead times.',
      'Supplier directory management, supplier-product mappings, purchase orders (POs), goods receipt notes (GRNs), and purchase/sales returns.',
      'Point-of-Sale (POS) retail billing, PDF invoice generation, and sales/inventory analytics reports.',
      'Optional authenticated intelligence modules including the AI Inventory Assistant and Live Supplier Intelligence discovery.',
    ],
  },
  {
    number: '3',
    title: 'User Registration and Account Responsibilities',
    body: [
      'To use the authenticated Service, you must be at least 18 years of age and legally capable of entering into a binding contract under the Indian Contract Act, 1872.',
      'Store Owners and Managers are responsible for providing accurate store onboarding details, assigning appropriate user roles (Owner, Manager, Staff) to authorized personnel, and ensuring that all staff members using the shop workspace comply with these Terms.',
    ],
  },
  {
    number: '4',
    title: 'Account Security and Credentials',
    body: [
      'You are responsible for maintaining the confidentiality of your login username, password, and linked Google Sign-In account credentials, as well as all activities occurring under your account.',
      'You must promptly notify your store administrator or [support@yourdomain.com] if you suspect any unauthorized access, credential compromise, or improper role assignment within your shop.',
    ],
  },
  {
    number: '5',
    title: 'Data Accuracy and User Responsibilities',
    body: [
      'You retain full responsibility for the accuracy, legality, and completeness of all product records, opening stock counts, purchase prices, selling prices, MRP values, GST/tax percentages, imported Excel spreadsheets, supplier contacts, and billing entries uploaded or recorded in your shop workspace.',
      'Retailers in India remain solely responsible for compliance with applicable Goods and Services Tax (GST) regulations, invoicing norms, weights and measures disclosures, and statutory bookkeeping obligations.',
    ],
  },
  {
    number: '6',
    title: 'Inventory and Stock Management Limitations',
    body: [
      'Smart reorder alerts, Average Daily Sales (ADS) metrics, stock valuations, and AI Inventory Assistant explanations are decision-support tools generated strictly from the data recorded in your workspace.',
      'They do not replace periodic physical stock audits, expiry/perishability checks, or independent financial and accounting review. We do not guarantee that automated reorder suggestions will prevent all stockouts, overstocking, or spoilage.',
    ],
  },
  {
    number: '7',
    title: 'Purchase Orders, Supplier Management, and Transactions',
    body: [
      'Kirana Inventory functions solely as a digital workflow and recordkeeping tool. We are not a party to, broker of, or guarantor for any commercial purchase, delivery, credit arrangement, return, or payment between your store and any wholesale supplier, distributor, or retail customer.',
      'Where you use Live Supplier Intelligence to research potential suppliers from public web sources, all candidate details (including contact numbers, rates, and minimum order quantities) are surfaced for evaluation only and must be independently verified by an authorized Owner or Manager before approving a supplier mapping or issuing a Purchase Order.',
    ],
  },
  {
    number: '8',
    title: 'Third-Party Services and Integrations',
    body: [
      'Certain features rely on external platforms and APIs, including Google Firebase (Authentication and Cloud Firestore), Google Sign-In, Google Gemini API (for the AI Inventory Assistant), and Olostep Live Web Data (for Live Supplier Intelligence).',
      'Your use of such integrated capabilities is subject to the availability and applicable terms of those third-party providers. We are not liable for delays, outages, rate limits, or output inaccuracies originating from external third-party APIs.',
    ],
  },
  {
    number: '9',
    title: 'Acceptable and Prohibited Use',
    body: [
      'You agree to use the Service strictly for lawful retail inventory and billing operations. You shall not:',
    ],
    bullets: [
      'Attempt to access, query, modify, or interfere with another store’s shopId data, accounts, or tenant-isolated collections.',
      'Bypass authentication, probe or exploit security rules, reverse-engineer platform source code, or disrupt server stability.',
      'Use the Service to generate fraudulent tax invoices, store unlawful content, or upload malicious files.',
      'Abuse automated API endpoints (including AI Assistant or supplier search endpoints) in a manner that degrades service for other users.',
    ],
  },
  {
    number: '10',
    title: 'Intellectual Property and Ownership',
    body: [
      'All software code, user interface designs, workflows, trademarks, and documentation comprising Kirana Inventory remain the intellectual property of [Legal Entity Name / Operator Name] or its respective licensors.',
      'You retain ownership of all store, catalog, supplier, inventory, and sales data entered into your shop workspace, and you grant us the limited technical right to host, process, and display that data to deliver the Service to your authorized users.',
    ],
  },
  {
    number: '11',
    title: 'Service Availability and Maintenance',
    body: [
      'We strive to maintain reliable availability of the Service but do not guarantee uninterrupted, error-free, or latency-free operation. Planned maintenance, cloud infrastructure updates, network disruptions, or third-party provider downtime may temporarily affect access.',
    ],
  },
  {
    number: '12',
    title: 'Limitation of Liability',
    body: [
      'To the maximum extent permitted under applicable Indian law, the Service is provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied, including merchantability, fitness for a particular purpose, or non-infringement.',
      'In no event shall [Legal Entity Name / Operator Name] be liable for any indirect, incidental, special, consequential, or punitive damages, or for loss of profits, revenue, inventory spoilage, tax penalties, or business interruption arising out of your use of or inability to use the Service. Where liability cannot be excluded under applicable law, aggregate liability shall be limited to [Liability Cap Placeholder, e.g., the total subscription fees paid by you in the preceding twelve (12) months, or INR 0 if accessed free of charge].',
    ],
  },
  {
    number: '13',
    title: 'Indemnification',
    body: [
      'You agree to indemnify and hold harmless [Legal Entity Name / Operator Name] and its operators from any claims, liabilities, losses, or regulatory demands arising from: (a) your breach of these Terms, (b) inaccurate pricing, GST, or billing data entered by your store, or (c) commercial disputes between your store and any supplier, customer, or tax authority.',
    ],
  },
  {
    number: '14',
    title: 'Suspension and Termination',
    body: [
      'We may suspend or terminate access to any user account or shop workspace if we reasonably detect a violation of these Terms, unauthorized cross-tenant activity, security abuse, or legal requirement.',
      'You may stop using the Service at any time and export your operational records prior to requesting workspace deactivation via [support@yourdomain.com]. Provisions relating to intellectual property, disclaimers, limitation of liability, indemnification, and governing law survive termination.',
    ],
  },
  {
    number: '15',
    title: 'Changes to Terms',
    body: [
      'We may revise these Terms from time to time to reflect operational, technical, or legal updates. Updated Terms will be published on this page with a revised effective date. Continued use of the Service after updated Terms are posted constitutes acceptance of the revised Terms.',
    ],
  },
  {
    number: '16',
    title: 'Governing Law and Dispute Resolution',
    body: [
      'These Terms shall be governed by and construed in accordance with the laws of India, without regard to conflict-of-law principles.',
      'Parties shall first attempt to resolve any dispute amicably in good faith within thirty (30) days of written notice. Failing amicable resolution, disputes shall be subject to the exclusive jurisdiction of the competent courts at [City, State, India] (or arbitration seated at [Arbitration Seat, City, India] under the Arbitration and Conciliation Act, 1996, if elected by mutual agreement).',
    ],
  },
  {
    number: '17',
    title: 'Contact Information',
    body: [
      'For questions, legal notices, or support inquiries regarding these Terms and Conditions, please contact:',
    ],
    bullets: [
      'Legal Entity / Operator Name: [Legal Entity Name / Operator Name]',
      'Registered Office Address: [Registered Office Address, City, State, PIN Code, India]',
      'Support & Legal Email: [support@yourdomain.com]',
      'Grievance Officer (India): [Grievance Officer Name, Email: grievance@yourdomain.com]',
    ],
  },
];

export default function TermsPage() {
  usePageMeta(
    'Terms and Conditions | Kirana Inventory Management',
    'Read the Terms and Conditions governing access to Kirana Inventory Management for retail store inventory, supplier management, purchasing, and POS billing.'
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
                <FileText className="w-4 h-4 text-teal-700" />
                Effective / Last Updated: December 3, 2026
              </span>
            </div>

            <Card className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/80 backdrop-blur-xl p-8 md:p-14">
              <header className="pb-8 mb-8 border-b border-slate-200/80">
                <p className="text-xs font-bold text-teal-700 uppercase tracking-widest mb-3">
                  Legal Documentation
                </p>
                <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight font-sans mb-4">
                  Terms and Conditions
                </h1>
                <p className="text-base sm:text-lg text-slate-700 font-medium leading-relaxed">
                  Terms of Service governing access to and operation of Kirana Inventory Management for retail store workflows in India.
                </p>
              </header>

              <div className="space-y-8">
                {TERMS_SECTIONS.map((section) => (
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
              <Link to="/privacy-policy" className="hover:text-teal-700">Privacy Policy</Link>
              <Link to="/terms" className="text-teal-700">Terms of Service</Link>
              <Link to="/login" className="hover:text-teal-700">Login</Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
