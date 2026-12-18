import type { SourceCitation } from '../types/conversation';

export type OfficialContentGroup =
  | 'Product pages'
  | 'Service fees & charges'
  | 'Notice board & regulatory updates'
  | 'FAQs & support'
  | 'Policies & disclosures';

export interface TrustedSourceEntry {
  id: string;
  group: OfficialContentGroup;
  title: string;
  url: string;
  description: string;
  effectiveDate: string;
}

export const TRUSTED_AU_BANK_SOURCES: readonly TrustedSourceEntry[] = [
  {
    id: 'au-savings-account',
    group: 'Product pages',
    title: 'AU Bank — Savings Accounts & Variants',
    url: 'https://www.au.bank.in/personal-banking/savings-account',
    description:
      'Digital, Regular, and Royale savings accounts, Video KYC onboarding, and balance policies.',
    effectiveDate: '2026-01-15',
  },
  {
    id: 'au-credit-cards',
    group: 'Product pages',
    title: 'AU Bank — Credit Cards (Zenith+, LIT & MITC)',
    url: 'https://www.au.bank.in/personal-banking/credit-cards',
    description:
      'Credit card variants, reward structures, eligibility norms, and card MITC terms.',
    effectiveDate: '2026-01-10',
  },
  {
    id: 'au-fixed-deposit',
    group: 'Product pages',
    title: 'AU Bank — Fixed Deposits',
    url: 'https://www.au.bank.in/personal-banking/fixed-deposit',
    description:
      'Term deposit options, senior citizen preferential benefits, and premature withdrawal rules.',
    effectiveDate: '2026-01-20',
  },
  {
    id: 'au-debit-card',
    group: 'Product pages',
    title: 'AU Bank — Debit Cards & Card Controls',
    url: 'https://www.au.bank.in/debit-card',
    description:
      'RuPay / Visa debit card variants, contactless limits, Green PIN setup, and AU 0101 controls.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-personal-loan',
    group: 'Product pages',
    title: 'AU Bank — Personal Loan & Home Loan',
    url: 'https://www.au.bank.in/personal-loan',
    description:
      'Loan eligibility, KYC/income/property documentation, and Key Fact Statement (KFS) terms.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-current-account',
    group: 'Product pages',
    title: 'AU Bank — Current Accounts & Business Banking',
    url: 'https://www.au.bank.in/current-account',
    description:
      'Business transactional accounts (AU Power Zero-Balance, Regular, Royale) and MSME solutions.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-service-fee',
    group: 'Service fees & charges',
    title: 'AU Bank — Service Fees & Schedule of Charges',
    url: 'https://www.au.bank.in/service-fee',
    description:
      'Official Service Fee Reckoners and Schedule of Charges for accounts, cards, and transfers.',
    effectiveDate: '2026-01-01',
  },
  {
    id: 'au-notice-board',
    group: 'Notice board & regulatory updates',
    title: 'AU Bank — Notice Board & Regulatory Updates',
    url: 'https://www.au.bank.in/notice-board',
    description:
      'Public notices, tariff updates, branch notices, and RBI customer communications.',
    effectiveDate: '2026-02-10',
  },
  {
    id: 'au-contact-us',
    group: 'FAQs & support',
    title: 'AU Bank — Contact Us & 24/7 Customer Support',
    url: 'https://www.au.bank.in/contact-us',
    description:
      '24/7 toll-free helpline (1800 1200 1200 / 1800 26 66677) and customercare@aubank.in.',
    effectiveDate: '2026-01-01',
  },
  {
    id: 'au-raise-complaint',
    group: 'FAQs & support',
    title: 'AU Bank — Raise a Complaint & Grievance Redressal',
    url: 'https://www.au.bank.in/raise-a-complaint',
    description:
      'Official complaint escalation portal and Regional / Principal Nodal Officer details.',
    effectiveDate: '2026-01-01',
  },
  {
    id: 'au-regulatory-disclosures',
    group: 'Policies & disclosures',
    title: 'AU Bank — Regulatory Disclosures & Deposit Policy',
    url: 'https://www.au.bank.in/regulatory-disclosures',
    description:
      'Statutory disclosures, Basel III, Deposit Policy, and DICGC deposit insurance coverage.',
    effectiveDate: '2026-01-05',
  },
  {
    id: 'au-privacy-policy',
    group: 'Policies & disclosures',
    title: 'AU Bank — Privacy Policy',
    url: 'https://www.au.bank.in/privacy-policy',
    description:
      'Official customer privacy standards, data protection, and consent disclosures.',
    effectiveDate: '2026-01-05',
  },
  {
    id: 'au-recurring-deposit',
    group: 'Product pages',
    title: 'AU Bank — Recurring Deposits (RD)',
    url: 'https://www.au.bank.in/personal-banking/term-deposits/recurring-deposits',
    description:
      'Systematic monthly savings via Recurring Deposits with flexible tenures.',
    effectiveDate: '2026-01-20',
  },
  {
    id: 'au-bank-locker',
    group: 'Product pages',
    title: 'AU Bank — Safe Deposit Lockers',
    url: 'https://www.au.bank.in/personal-banking/bank-locker',
    description:
      'Branch safe deposit locker sizes, allotment, and security guidelines.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-nri-upi',
    group: 'Product pages',
    title: 'AU Bank — NRI Banking & UPI for NRIs',
    url: 'https://www.au.bank.in/personal-banking/digital-banking/upi-for-nris',
    description:
      'NRE/NRO account services and UPI payments using international mobile numbers.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-fastag',
    group: 'Product pages',
    title: 'AU Bank — NETC FASTag',
    url: 'https://www.au.bank.in/personal-banking/digital-banking/payments/fastag',
    description:
      'RFID highway toll payments, FASTag issuance, and online recharge.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-msme-loans',
    group: 'Product pages',
    title: 'AU Bank — MSME & Business Loan Documents',
    url: 'https://www.au.bank.in/blogs/msme-business-loan-documents-and-eligibility',
    description:
      'KYC, GST/Udyam registration, ITR financials, and MSME loan eligibility.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-gold-loan-lap',
    group: 'Product pages',
    title: 'AU Bank — Gold Loan vs Loan Against Property',
    url: 'https://www.au.bank.in/blogs/gold-loan-vs-loan-against-property-what-is-the-difference',
    description:
      'Comparison of Gold Loan (jewellery pledge) vs Loan Against Property.',
    effectiveDate: '2026-01-18',
  },
  {
    id: 'au-0101-faqs',
    group: 'FAQs & support',
    title: 'AU Bank — AU 0101 Mobile Banking App FAQs',
    url: 'https://www.au.bank.in/personal-banking/digital-banking/au-0101-mobile-banking-app/faqs',
    description:
      'AU 0101 App, NetBanking, UPI, card controls, and digital banking FAQs.',
    effectiveDate: '2026-01-15',
  },
  {
    id: 'au-terms-conditions',
    group: 'Policies & disclosures',
    title: 'AU Bank — Terms & Conditions Hub',
    url: 'https://www.au.bank.in/terms-and-conditions',
    description:
      'Official legal terms covering accounts, cards, NEFT/RTGS/IMPS, and UPI.',
    effectiveDate: '2026-01-05',
  },
];

const FIXTURE_TO_SOURCE_IDS: Record<string, string[]> = {
  'open-savings-account': ['au-savings-account', 'au-contact-us'],
  'savings-minimum-balance': ['au-savings-account', 'au-service-fee'],
  'zenith-plus-charges': ['au-credit-cards', 'au-service-fee'],
  'fd-premature-withdrawal': ['au-fixed-deposit', 'au-regulatory-disclosures'],
  'neft-rtgs-imps-limits': ['au-service-fee', 'au-notice-board'],
};

export function getCitationsForFixture(fixtureId: string): SourceCitation[] {
  const ids = FIXTURE_TO_SOURCE_IDS[fixtureId] ?? ['au-savings-account', 'au-service-fee'];
  return ids
    .map((id) => TRUSTED_AU_BANK_SOURCES.find((src) => src.id === id))
    .filter((src): src is TrustedSourceEntry => Boolean(src))
    .map((src) => ({
      docId: src.id,
      title: src.title,
      url: src.url,
      category: src.group,
      effectiveDate: src.effectiveDate,
      version: 1,
      status: 'CURRENT' as const,
      snippet: src.description,
    }));
}
