// Tagging rules for corpus documents: products, topics and regulated entity types. Rules are data
// (edit them here, no code change), matched case-insensitively on the title first, then the body.
// Title matches always count; body matches need at least MIN_BODY_HITS occurrences.
const MIN_BODY_HITS = 3;

export const PRODUCT_RULES = {
  "credit-card": [/credit cards?/],
  "debit-card": [/debit cards?/],
  "prepaid-card": [/prepaid payment instruments?|\bppis?\b/],
  upi: [/\bupi\b|unified payments interface/],
  "gold-loan": [/gold loans?|gold (and|&) silver|gold jewellery|pledge of gold/],
  "home-loan": [/housing loans?|home loans?|housing finance/],
  "personal-loan": [/personal loans?|consumer credit/],
  "msme-loan": [/\bmsmes?\b|micro,? small and medium/],
  "digital-lending": [/digital lending|lending service providers?|\blsps?\b/],
  "co-lending": [/co-lending/],
  microfinance: [/microfinance|micro finance/],
  "agri-loan": [/agricultur|kisan|farm credit/],
  "education-loan": [/education loans?/],
  overdraft: [/overdrafts?/],
  "payment-aggregator": [/payment aggregators?/],
  "payment-gateway": [/payment gateways?/],
  "cross-border-payments": [/cross[- ]border|remittance|\blrs\b|foreign exchange|forex/],
  deposits: [/deposits?\b/],
  "bnpl": [/buy now,? pay later|\bbnpl\b/],
  "card-tokenisation": [/tokenis|tokeniz/],
  "net-banking": [/internet banking|net banking/],
  "atm": [/\batms?\b|automated teller/],
};

export const TOPIC_RULES = {
  kyc: [/know your customer|\bkyc\b|customer due diligence/],
  "aml-cft": [/money laundering|\baml\b|terrorist financing|\bcft\b/],
  cybersecurity: [/cyber ?security|cyber resilience|information security/],
  "it-governance": [/information technology|it governance|technology risk|it outsourcing/],
  outsourcing: [/outsourcing/],
  fraud: [/\bfrauds?\b/],
  "interest-rates": [/interest rates?|benchmark|\bmclr\b|external benchmark/],
  "fair-practices": [/fair practices?|responsible (business )?conduct|customer service|grievance/],
  "grievance-redress": [/grievance|ombudsman|complaints?/],
  "asset-classification": [/asset classification|\bnpas?\b|non-performing|provisioning|\birac\b/],
  capital: [/capital adequacy|basel|capital requirements?|\bcrar\b/],
  liquidity: [/liquidity|\blcr\b|\bnsfr\b/],
  "priority-sector": [/priority sector/],
  "credit-information": [/credit information|\bcics?\b/],
  "governance": [/corporate governance|board of directors|fit and proper/],
  "payments-security": [/authentication|additional factor|\bafa\b|payment security/],
  "failed-transactions": [/failed transactions?|turn around time|\btat\b/],
  "data-privacy": [/data (privacy|protection|localisation|storage)|privacy policy/],
  "artificial-intelligence": [/artificial intelligence|\bai\b|machine learning|\bml models?\b/],
  "climate-risk": [/climate|sustainab|green deposits?/],
  "foreign-exchange": [/foreign exchange|\bfema\b|external commercial borrowing/],
  "disclosure": [/disclosure|key facts? statement|\bkfs\b/],
  "recovery-agents": [/recovery agents?|collection agents?/],
  "penal-charges": [/penal charges?|penal interest/],
  "licensing": [/licen[cs]ing|authorisation|registration/],
};

export const ENTITY_RULES = {
  "Commercial Banks": [/commercial banks?/],
  "Small Finance Banks": [/small finance banks?/],
  "Payments Banks": [/payments banks?/],
  "Regional Rural Banks": [/regional rural banks?/],
  "Local Area Banks": [/local area banks?/],
  "Urban Co-operative Banks": [/urban co-?operative banks?/],
  "Rural Co-operative Banks": [/rural co-?operative banks?|state co-?operative|district central co-?operative/],
  "Non-Banking Financial Companies": [/non-banking financial|\bnbfcs?\b/],
  "All India Financial Institutions": [/all india financial institutions?|\baifis?\b/],
  "Asset Reconstruction Companies": [/asset reconstruction/],
  "Credit Information Companies": [/credit information compan/],
  "Payment System Operators": [/payment system (operators?|providers?|participants?)|non-bank payment|\bpsos?\b/],
};

const count = (re, s) => (s.match(new RegExp(re.source, "gi")) || []).length;
function apply(rules, title, body) {
  const t = title.toLowerCase(), b = body.toLowerCase();
  return Object.entries(rules).filter(([, res]) => res.some((re) => re.test(t) || count(re, b) >= MIN_BODY_HITS)).map(([k]) => k);
}

export function tagDocument(title, body) {
  return { products: apply(PRODUCT_RULES, title, body), topics: apply(TOPIC_RULES, title, body) };
}
export function entityFromTitle(title) {
  const t = title.toLowerCase();
  return Object.entries(ENTITY_RULES).filter(([, res]) => res.some((re) => re.test(t))).map(([k]) => k);
}
