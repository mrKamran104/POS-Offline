/**
 * Generate Payilo Pharmacy import CSV — 5000 unique medicine catalog rows.
 * Output: data/medicine-master/payilo-medicine-master-5000.csv
 *
 * Repo-only catalog for install/import by the reseller. Not shipped in web
 * (Vite) or desktop (electron-builder files whitelist / !data/**).
 *
 * Usage: node scripts/data/generate-medicine-master-5000.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(ROOT, 'data/medicine-master');
const OUT_FILE = path.join(OUT_DIR, 'payilo-medicine-master-5000.csv');
const TARGET = 5000;

const HEADERS = [
  'Name',
  'Generic Name',
  'Manufacturer',
  'Pack Size',
  'Pieces per Pack',
  'Unit',
  'SKU',
  'Barcode',
  'Barcode Alt',
  'Category',
  'Location',
  'Trade Price',
  'Retail / MRP',
  'Wholesale',
  'Reorder Level',
];

/** Well-known brand → manufacturer (Pakistan retail). */
const BRAND_COMPANY = {
  Panadol: 'GSK',
  Calpol: 'GSK',
  Disprin: 'Reckitt',
  Brufen: 'Abbott',
  Augmentin: 'GSK',
  Amoxil: 'GSK',
  Ventolin: 'GSK',
  Seretide: 'GSK',
  Zovirax: 'GSK',
  Betnovate: 'GSK',
  Flagyl: 'Sanofi',
  Enterogermina: 'Sanofi',
  Plavix: 'Sanofi',
  Amaryl: 'Sanofi',
  Lantus: 'Sanofi',
  Glucophage: 'Merck',
  Concor: 'Merck',
  Rigix: 'Merck',
  Evion: 'Merck',
  Neurobion: 'Merck',
  Nexum: 'Getz Pharma',
  Risek: 'Getz Pharma',
  Eziday: 'Getz Pharma',
  Gravinate: 'Hilton Pharma',
  Montair: 'Hilton Pharma',
  Arinac: 'Abbott',
  Klaricid: 'Abbott',
  Duphaston: 'Abbott',
  Lipitor: 'Pfizer',
  Norvasc: 'Pfizer',
  Zoloft: 'Pfizer',
  Diflucan: 'Pfizer',
  Zithromax: 'Pfizer',
  Xanax: 'Pfizer',
  Ponstan: 'Pfizer',
  Feldene: 'Pfizer',
  Celebrex: 'Pfizer',
  Viagra: 'Pfizer',
  Folvite: 'Pfizer',
  Crestor: 'AstraZeneca',
  Losec: 'AstraZeneca',
  Meronem: 'AstraZeneca',
  Singulair: 'MSD',
  Januvia: 'MSD',
  Cozaar: 'MSD',
  Fosamax: 'MSD',
  Canesten: 'Bayer',
  Claritin: 'Bayer',
  Aerius: 'Bayer',
  Motilium: 'Janssen',
  Imodium: 'Janssen',
  Voltral: 'Novartis',
  Tegretol: 'Novartis',
  Lamisil: 'Novartis',
  Gaviscon: 'Reckitt',
  Strepsils: 'Reckitt',
  Dettol: 'Reckitt',
  Hydryllin: 'Searle',
  'Nuberol Forte': 'Searle',
  Aldactone: 'Searle',
  Cialis: 'Eli Lilly',
  Prozac: 'Eli Lilly',
  Humulin: 'Eli Lilly',
  Eltroxin: 'GSK',
  Thyrox: 'Martin Dow',
  Cefspan: 'Highnoon',
};

const MANUFACTURERS = [
  'GSK',
  'Abbott',
  'Getz Pharma',
  'Searle',
  'Hilton Pharma',
  'Highnoon',
  'Sami Pharma',
  'Martin Dow',
  'OBS Pharma',
  'The Searle Company',
  'Pfizer',
  'Sanofi',
  'Novartis',
  'Bayer',
  'Reckitt',
  'Merck',
  'PharmEvo',
  'Wilshire',
  'Ferozsons',
  'Barrett Hodgson',
  'AGP',
  'CCL Pharma',
  'Indus Pharma',
  'Nabiqasim',
  'Bosch Pharma',
  'Horizon Pharma',
  'Atco Labs',
  'Zafa Pharma',
  'Maple Pharma',
  'Genix Pharma',
  'Platinum Pharma',
  'Werrick Pharma',
  'Vision Pharma',
  'CSH Pharma',
  'Helix Pharma',
  'Brookes Pharma',
  'Macter',
  'Tabros Pharma',
  'English Pharma',
  'Amson Vaccines',
  'Bristol Myers',
  'Eli Lilly',
  'AstraZeneca',
  'Roche',
  'MSD',
  'Takeda',
  'Cipla',
  'Dr Reddy',
  'Sun Pharma',
  'Hilton',
];

/** [brand, generic, form, strengths[], packSizes[], category, baseTrade] */
const BRANDED = [
  ['Panadol', 'Paracetamol', 'Tab', ['500mg', '650mg'], ["10's", "20's", "100's"], 'Analgesic', 18],
  ['Calpol', 'Paracetamol', 'Syrup', ['120mg/5ml', '250mg/5ml'], ['60ml', '100ml'], 'Analgesic', 85],
  ['Disprin', 'Aspirin', 'Tab', ['300mg', '75mg'], ["10's", "30's"], 'Analgesic', 22],
  ['Brufen', 'Ibuprofen', 'Tab', ['200mg', '400mg', '600mg'], ["10's", "20's"], 'Analgesic', 45],
  ['Nuberol Forte', 'Paracetamol + Orphenadrine', 'Tab', ['450/35mg'], ["10's", "20's"], 'Analgesic', 55],
  ['Ponstan', 'Mefenamic Acid', 'Tab', ['250mg', '500mg'], ["10's", "20's"], 'Analgesic', 40],
  ['Arinac', 'Ibuprofen + Pseudoephedrine', 'Tab', ['200/30mg'], ["10's", "20's"], 'Cold & Flu', 55],
  ['Rigix', 'Cetirizine', 'Tab', ['10mg'], ["10's", "30's"], 'Antihistamine', 35],
  ['Telfast', 'Fexofenadine', 'Tab', ['120mg', '180mg'], ["10's"], 'Antihistamine', 95],
  ['Avil', 'Pheniramine', 'Tab', ['25mg', '50mg'], ["10's", "20's"], 'Antihistamine', 18],
  ['Zyrtec', 'Cetirizine', 'Tab', ['10mg'], ["10's"], 'Antihistamine', 120],
  ['Xyzal', 'Levocetirizine', 'Tab', ['5mg'], ["10's"], 'Antihistamine', 85],
  ['Gravinate', 'Dimenhydrinate', 'Tab', ['50mg'], ["10's", "20's"], 'Antiemetic', 28],
  ['Motilium', 'Domperidone', 'Tab', ['10mg'], ["10's", "30's"], 'Antiemetic', 65],
  ['Stemetil', 'Prochlorperazine', 'Tab', ['5mg', '10mg'], ["10's"], 'Antiemetic', 40],
  ['Nexum', 'Esomeprazole', 'Cap', ['20mg', '40mg'], ["14's", "28's"], 'GI', 280],
  ['Risek', 'Omeprazole', 'Cap', ['20mg', '40mg'], ["14's", "28's"], 'GI', 95],
  ['Losec', 'Omeprazole', 'Cap', ['20mg'], ["14's"], 'GI', 220],
  ['Zantac', 'Ranitidine', 'Tab', ['150mg', '300mg'], ["10's", "20's"], 'GI', 45],
  ['Famot', 'Famotidine', 'Tab', ['20mg', '40mg'], ["10's", "20's"], 'GI', 35],
  ['Gaviscon', 'Alginate Antacid', 'Syrup', ['Liquid'], ['150ml', '300ml'], 'GI', 180],
  ['Buscopan', 'Hyoscine Butylbromide', 'Tab', ['10mg'], ["10's", "20's"], 'GI', 55],
  ['Duspatalin', 'Mebeverine', 'Tab', ['135mg'], ["10's", "30's"], 'GI', 140],
  ['Enterogermina', 'Bacillus Clausii', 'Suspension', ['2 Billion'], ['5ml'], 'GI', 420],
  ['Flagyl', 'Metronidazole', 'Tab', ['200mg', '400mg'], ["10's", "20's"], 'Antibiotic', 25],
  ['Augmentin', 'Amoxicillin + Clavulanate', 'Tab', ['375mg', '625mg', '1g'], ["6's", "10's"], 'Antibiotic', 180],
  ['Amoxil', 'Amoxicillin', 'Cap', ['250mg', '500mg'], ["10's", "20's"], 'Antibiotic', 45],
  ['Ciproxin', 'Ciprofloxacin', 'Tab', ['250mg', '500mg'], ["10's"], 'Antibiotic', 95],
  ['Klaricid', 'Clarithromycin', 'Tab', ['250mg', '500mg'], ["10's", "14's"], 'Antibiotic', 220],
  ['Zithromax', 'Azithromycin', 'Tab', ['250mg', '500mg'], ["3's", "6's"], 'Antibiotic', 280],
  ['Vibramycin', 'Doxycycline', 'Cap', ['100mg'], ["10's"], 'Antibiotic', 85],
  ['Septran', 'Sulfamethoxazole + Trimethoprim', 'Tab', ['400/80mg', '800/160mg'], ["10's", "20's"], 'Antibiotic', 30],
  ['Dalacin C', 'Clindamycin', 'Cap', ['150mg', '300mg'], ["10's"], 'Antibiotic', 160],
  ['Tavanic', 'Levofloxacin', 'Tab', ['250mg', '500mg', '750mg'], ["5's", "10's"], 'Antibiotic', 180],
  ['Fucidin', 'Fusidic Acid', 'Cream', ['2%'], ['15g', '30g'], 'Antibiotic', 220],
  ['Bactrim', 'Sulfamethoxazole + Trimethoprim', 'Tab', ['400/80mg'], ["10's"], 'Antibiotic', 55],
  ['Hydryllin', 'Diphenhydramine', 'Syrup', ['DM', 'Expectorant'], ['120ml'], 'Respiratory', 95],
  ['Telfast D', 'Fexofenadine + Pseudoephedrine', 'Tab', ['60/120mg'], ["10's"], 'Cold & Flu', 160],
  ['Ventolin', 'Salbutamol', 'Inhaler', ['100mcg'], ['200md'], 'Respiratory', 320],
  ['Seretide', 'Salmeterol + Fluticasone', 'Inhaler', ['25/125', '25/250'], ['120md'], 'Respiratory', 980],
  ['Singulair', 'Montelukast', 'Tab', ['4mg', '5mg', '10mg'], ["10's", "14's"], 'Respiratory', 280],
  ['Atrovent', 'Ipratropium', 'Inhaler', ['20mcg'], ['200md'], 'Respiratory', 450],
  ['Glucophage', 'Metformin', 'Tab', ['500mg', '850mg', '1000mg'], ["30's", "50's"], 'Diabetes', 45],
  ['Diamicron', 'Gliclazide', 'Tab', ['30mg', '60mg', '80mg'], ["30's"], 'Diabetes', 180],
  ['Amaryl', 'Glimepiride', 'Tab', ['1mg', '2mg', '3mg', '4mg'], ["30's"], 'Diabetes', 95],
  ['Januvia', 'Sitagliptin', 'Tab', ['50mg', '100mg'], ["28's"], 'Diabetes', 1200],
  ['Lantus', 'Insulin Glargine', 'Injection', ['100IU/ml'], ['3ml'], 'Diabetes', 2800],
  ['Humulin', 'Human Insulin', 'Injection', ['70/30', 'R', 'N'], ['10ml'], 'Diabetes', 650],
  ['Concor', 'Bisoprolol', 'Tab', ['2.5mg', '5mg', '10mg'], ["30's"], 'Cardiac', 95],
  ['Norvasc', 'Amlodipine', 'Tab', ['5mg', '10mg'], ["30's"], 'Cardiac', 120],
  ['Cozaar', 'Losartan', 'Tab', ['25mg', '50mg', '100mg'], ["30's"], 'Cardiac', 180],
  ['Lipitor', 'Atorvastatin', 'Tab', ['10mg', '20mg', '40mg'], ["30's"], 'Cardiac', 220],
  ['Crestor', 'Rosuvastatin', 'Tab', ['5mg', '10mg', '20mg'], ["30's"], 'Cardiac', 280],
  ['Plavix', 'Clopidogrel', 'Tab', ['75mg'], ["30's"], 'Cardiac', 450],
  ['Lasix', 'Furosemide', 'Tab', ['40mg'], ["10's", "30's"], 'Cardiac', 25],
  ['Aldactone', 'Spironolactone', 'Tab', ['25mg', '100mg'], ["10's", "30's"], 'Cardiac', 55],
  ['Inderal', 'Propranolol', 'Tab', ['10mg', '40mg'], ["30's"], 'Cardiac', 40],
  ['Tenormin', 'Atenolol', 'Tab', ['25mg', '50mg', '100mg'], ["30's"], 'Cardiac', 35],
  ['Coveram', 'Perindopril + Amlodipine', 'Tab', ['5/5', '5/10', '10/10'], ["30's"], 'Cardiac', 380],
  ['Exforge', 'Amlodipine + Valsartan', 'Tab', ['5/80', '5/160', '10/160'], ["28's"], 'Cardiac', 520],
  ['Xanax', 'Alprazolam', 'Tab', ['0.25mg', '0.5mg', '1mg'], ["10's", "30's"], 'CNS', 45],
  ['Valium', 'Diazepam', 'Tab', ['5mg', '10mg'], ["10's"], 'CNS', 35],
  ['Lexotanil', 'Bromazepam', 'Tab', ['1.5mg', '3mg', '6mg'], ["10's", "30's"], 'CNS', 55],
  ['Stilnox', 'Zolpidem', 'Tab', ['10mg'], ["10's"], 'CNS', 180],
  ['Seroxat', 'Paroxetine', 'Tab', ['20mg'], ["30's"], 'CNS', 320],
  ['Prozac', 'Fluoxetine', 'Cap', ['20mg'], ["30's"], 'CNS', 280],
  ['Zoloft', 'Sertraline', 'Tab', ['50mg', '100mg'], ["30's"], 'CNS', 350],
  ['Depakine', 'Sodium Valproate', 'Tab', ['200mg', '500mg'], ["30's"], 'CNS', 180],
  ['Tegretol', 'Carbamazepine', 'Tab', ['200mg', '400mg'], ["30's"], 'CNS', 95],
  ['Epilim', 'Sodium Valproate', 'Tab', ['200mg', '500mg'], ["30's"], 'CNS', 160],
  ['Neurobion', 'Vitamin B1/B6/B12', 'Tab', ['Forte'], ["10's", "30's"], 'Vitamin', 55],
  ['Becosules', 'Vitamin B Complex', 'Cap', ['Z'], ["30's"], 'Vitamin', 85],
  ['Calcium Sandoz', 'Calcium', 'Tab', ['500mg'], ["20's"], 'Vitamin', 95],
  ['Ossopan', 'Ossein Mineral Complex', 'Tab', ['800mg'], ["30's"], 'Vitamin', 220],
  ['Vidaylin', 'Multivitamin', 'Syrup', ['Kids', 'Adult'], ['100ml', '200ml'], 'Vitamin', 140],
  ['Surbex Z', 'Vitamin B + Zinc', 'Tab', [''], ["30's"], 'Vitamin', 120],
  ['Folvite', 'Folic Acid', 'Tab', ['5mg'], ["30's"], 'Vitamin', 25],
  ['Fesovit', 'Iron + Vitamins', 'Cap', [''], ["30's"], 'Vitamin', 95],
  ['Voltral', 'Diclofenac', 'Tab', ['50mg', '75mg', '100mg'], ["10's", "20's"], 'Analgesic', 45],
  ['Voltral Emulgel', 'Diclofenac', 'Gel', ['1%'], ['20g', '50g'], 'Analgesic', 180],
  ['Feldene', 'Piroxicam', 'Cap', ['10mg', '20mg'], ["10's"], 'Analgesic', 65],
  ['Celebrex', 'Celecoxib', 'Cap', ['100mg', '200mg'], ["10's"], 'Analgesic', 280],
  ['Tramadol', 'Tramadol', 'Cap', ['50mg', '100mg'], ["10's"], 'Analgesic', 55],
  ['Myonal', 'Eperisone', 'Tab', ['50mg'], ["10's", "30's"], 'Muscle Relaxant', 140],
  ['Sirdalud', 'Tizanidine', 'Tab', ['2mg', '4mg'], ["10's"], 'Muscle Relaxant', 95],
  ['Prednisolone', 'Prednisolone', 'Tab', ['5mg', '20mg'], ["10's", "20's"], 'Steroid', 25],
  ['Deltacortril', 'Prednisolone', 'Tab', ['5mg'], ["20's"], 'Steroid', 40],
  ['Dexa', 'Dexamethasone', 'Tab', ['0.5mg', '4mg'], ["10's"], 'Steroid', 30],
  ['Betnovate', 'Betamethasone', 'Cream', ['0.1%'], ['15g', '30g'], 'Dermatology', 95],
  ['Fucicort', 'Fusidic Acid + Betamethasone', 'Cream', [''], ['15g'], 'Dermatology', 280],
  ['Quadriderm', 'Betamethasone + Gentamicin + Clotrimazole', 'Cream', [''], ['15g'], 'Dermatology', 160],
  ['Canesten', 'Clotrimazole', 'Cream', ['1%'], ['20g'], 'Dermatology', 120],
  ['Lamisil', 'Terbinafine', 'Cream', ['1%'], ['15g'], 'Dermatology', 320],
  ['Differin', 'Adapalene', 'Gel', ['0.1%'], ['30g'], 'Dermatology', 450],
  ['Retin-A', 'Tretinoin', 'Cream', ['0.025%', '0.05%'], ['20g'], 'Dermatology', 380],
  ['Otrivin', 'Xylometazoline', 'Nasal Spray', ['0.05%', '0.1%'], ['10ml'], 'ENT', 140],
  ['Nasivion', 'Oxymetazoline', 'Nasal Drops', ['0.025%', '0.05%'], ['10ml'], 'ENT', 95],
  ['Sofradex', 'Framycetin + Dexamethasone', 'Ear Drops', [''], ['8ml'], 'ENT', 180],
  ['Ciplox Eye', 'Ciprofloxacin', 'Eye Drops', ['0.3%'], ['5ml', '10ml'], 'Ophthalmic', 85],
  ['Tobradex', 'Tobramycin + Dexamethasone', 'Eye Drops', [''], ['5ml'], 'Ophthalmic', 320],
  ['Refresh Tears', 'Carboxymethylcellulose', 'Eye Drops', ['0.5%'], ['10ml', '15ml'], 'Ophthalmic', 220],
  ['Systane', 'Lubricant Eye Drops', 'Eye Drops', [''], ['10ml'], 'Ophthalmic', 380],
  ['Duphaston', 'Dydrogesterone', 'Tab', ['10mg'], ["20's"], 'Gynecology', 450],
  ['Provera', 'Medroxyprogesterone', 'Tab', ['5mg', '10mg'], ["10's"], 'Gynecology', 95],
  ['Novelon', 'Desogestrel + Ethinylestradiol', 'Tab', [''], ["21's"], 'Gynecology', 180],
  ['Gynazole', 'Butoconazole', 'Cream', ['2%'], ['5g'], 'Gynecology', 220],
  ['Flucon', 'Fluconazole', 'Cap', ['150mg'], ["1's", "4's"], 'Antifungal', 45],
  ['Diflucan', 'Fluconazole', 'Cap', ['150mg'], ["1's"], 'Antifungal', 280],
  ['Nizoral', 'Ketoconazole', 'Shampoo', ['2%'], ['60ml', '100ml'], 'Antifungal', 320],
  ['Sporanox', 'Itraconazole', 'Cap', ['100mg'], ["4's", "15's"], 'Antifungal', 380],
  ['Acyclovir', 'Acyclovir', 'Tab', ['200mg', '400mg', '800mg'], ["10's", "25's"], 'Antiviral', 55],
  ['Zovirax', 'Acyclovir', 'Cream', ['5%'], ['5g', '10g'], 'Antiviral', 280],
  ['Tamiflu', 'Oseltamivir', 'Cap', ['75mg'], ["10's"], 'Antiviral', 1800],
  ['Imodium', 'Loperamide', 'Cap', ['2mg'], ["6's", "12's"], 'GI', 95],
  ['Lomotil', 'Diphenoxylate + Atropine', 'Tab', [''], ["10's"], 'GI', 40],
  ['Dulcolax', 'Bisacodyl', 'Tab', ['5mg'], ["10's", "30's"], 'GI', 55],
  ['Lactulose', 'Lactulose', 'Syrup', [''], ['100ml', '200ml'], 'GI', 120],
  ['Creon', 'Pancreatin', 'Cap', ['10000', '25000'], ["20's", "50's"], 'GI', 650],
  ['Urispas', 'Flavoxate', 'Tab', ['200mg'], ["10's"], 'Urology', 140],
  ['Xatral', 'Alfuzosin', 'Tab', ['10mg'], ["30's"], 'Urology', 380],
  ['Tamsulosin', 'Tamsulosin', 'Cap', ['0.4mg'], ["30's"], 'Urology', 180],
  ['Viagra', 'Sildenafil', 'Tab', ['50mg', '100mg'], ["4's"], 'Urology', 450],
  ['Cialis', 'Tadalafil', 'Tab', ['10mg', '20mg'], ["4's"], 'Urology', 520],
  ['Thyrox', 'Levothyroxine', 'Tab', ['25mcg', '50mcg', '75mcg', '100mcg'], ["30's", "100's"], 'Hormone', 45],
  ['Eltroxin', 'Levothyroxine', 'Tab', ['50mcg', '100mcg'], ["100's"], 'Hormone', 85],
  ['Neomercazole', 'Carbimazole', 'Tab', ['5mg'], ["100's"], 'Hormone', 95],
  ['Warfarin', 'Warfarin', 'Tab', ['1mg', '3mg', '5mg'], ["30's"], 'Cardiac', 35],
  ['Clexane', 'Enoxaparin', 'Injection', ['40mg', '60mg'], ['0.4ml', '0.6ml'], 'Cardiac', 650],
  ['Heparin', 'Heparin', 'Injection', ['5000IU'], ['5ml'], 'Cardiac', 180],
  ['Isordil', 'Isosorbide Dinitrate', 'Tab', ['5mg', '10mg'], ["30's"], 'Cardiac', 40],
  ['Angised', 'Glyceryl Trinitrate', 'Tab', ['0.5mg'], ["30's"], 'Cardiac', 55],
  ['Serc', 'Betahistine', 'Tab', ['8mg', '16mg', '24mg'], ["30's"], 'ENT', 140],
  ['Stugeron', 'Cinnarizine', 'Tab', ['25mg', '75mg'], ["20's", "50's"], 'ENT', 65],
  ['Betaserc', 'Betahistine', 'Tab', ['16mg', '24mg'], ["30's"], 'ENT', 220],
  ['Allopurinol', 'Allopurinol', 'Tab', ['100mg', '300mg'], ["30's"], 'Gout', 35],
  ['Zyloric', 'Allopurinol', 'Tab', ['100mg', '300mg'], ["30's"], 'Gout', 85],
  ['Colchicine', 'Colchicine', 'Tab', ['0.5mg'], ["20's"], 'Gout', 45],
  ['Methotrexate', 'Methotrexate', 'Tab', ['2.5mg', '10mg'], ["10's"], 'Rheumatology', 55],
  ['Plaquenil', 'Hydroxychloroquine', 'Tab', ['200mg'], ["30's"], 'Rheumatology', 280],
  ['Arava', 'Leflunomide', 'Tab', ['10mg', '20mg'], ["30's"], 'Rheumatology', 650],
  ['Omnicef', 'Cefdinir', 'Cap', ['300mg'], ["10's"], 'Antibiotic', 380],
  ['Cefspan', 'Cefixime', 'Cap', ['200mg', '400mg'], ["5's", "10's"], 'Antibiotic', 180],
  ['Suprax', 'Cefixime', 'Tab', ['200mg', '400mg'], ["5's"], 'Antibiotic', 320],
  ['Zinnat', 'Cefuroxime', 'Tab', ['250mg', '500mg'], ["10's"], 'Antibiotic', 280],
  ['Rocephin', 'Ceftriaxone', 'Injection', ['250mg', '500mg', '1g'], ['Vial'], 'Antibiotic', 180],
  ['Fortum', 'Ceftazidime', 'Injection', ['500mg', '1g'], ['Vial'], 'Antibiotic', 320],
  ['Meronem', 'Meropenem', 'Injection', ['500mg', '1g'], ['Vial'], 'Antibiotic', 1200],
  ['Tygacil', 'Tigecycline', 'Injection', ['50mg'], ['Vial'], 'Antibiotic', 2800],
  ['Linezolid', 'Linezolid', 'Tab', ['600mg'], ["10's"], 'Antibiotic', 980],
  ['Vancomycin', 'Vancomycin', 'Injection', ['500mg', '1g'], ['Vial'], 'Antibiotic', 450],
  ['Amikacin', 'Amikacin', 'Injection', ['250mg', '500mg'], ['2ml'], 'Antibiotic', 95],
  ['Gentamicin', 'Gentamicin', 'Injection', ['80mg'], ['2ml'], 'Antibiotic', 35],
  ['Metronidazole IV', 'Metronidazole', 'Infusion', ['500mg'], ['100ml'], 'Antibiotic', 85],
  ['Normal Saline', 'Sodium Chloride 0.9%', 'Infusion', [''], ['100ml', '500ml', '1000ml'], 'IV Fluid', 45],
  ['Dextrose', 'Dextrose', 'Infusion', ['5%', '10%'], ['500ml', '1000ml'], 'IV Fluid', 55],
  ['Ringer Lactate', 'Compound Sodium Lactate', 'Infusion', [''], ['500ml', '1000ml'], 'IV Fluid', 60],
  ['ORS', 'Oral Rehydration Salts', 'Sachet', ['WHO'], ["1's", "10's"], 'GI', 15],
  ['Electral', 'ORS', 'Sachet', [''], ["1's", "20's"], 'GI', 18],
  ['Pedialyte', 'ORS', 'Solution', [''], ['250ml', '500ml'], 'GI', 140],
  ['Ensure', 'Nutritional Supplement', 'Powder', ['Vanilla', 'Chocolate'], ['400g'], 'Nutrition', 1800],
  ['Pediasure', 'Pediatric Nutrition', 'Powder', ['Vanilla'], ['400g'], 'Nutrition', 2200],
  ['Glucerna', 'Diabetic Nutrition', 'Powder', [''], ['400g'], 'Nutrition', 2400],
  ['Cetaphil', 'Gentle Cleanser', 'Lotion', [''], ['125ml', '250ml'], 'Dermatology', 650],
  ['Physiogel', 'Emollient', 'Cream', [''], ['75ml', '150ml'], 'Dermatology', 980],
  ['Betadine', 'Povidone Iodine', 'Solution', ['10%'], ['50ml', '100ml', '500ml'], 'Antiseptic', 95],
  ['Savlon', 'Chlorhexidine + Cetrimide', 'Solution', [''], ['100ml', '250ml', '500ml'], 'Antiseptic', 85],
  ['Dettol', 'Chloroxylenol', 'Solution', [''], ['100ml', '250ml', '500ml'], 'Antiseptic', 95],
  ['Pyodine', 'Povidone Iodine', 'Ointment', ['10%'], ['15g', '25g'], 'Antiseptic', 55],
  ['Hydrogen Peroxide', 'Hydrogen Peroxide', 'Solution', ['6%'], ['100ml', '450ml'], 'Antiseptic', 35],
  ['Spirit', 'Surgical Spirit', 'Solution', [''], ['100ml', '450ml'], 'Antiseptic', 40],
  ['Cotton Wool', 'Absorbent Cotton', 'Pack', [''], ['100g', '200g', '500g'], 'Surgical', 80],
  ['Bandage', 'Crepe Bandage', 'Roll', [''], ['5cm', '7.5cm', '10cm'], 'Surgical', 45],
  ['Syringe', 'Disposable Syringe', 'Pcs', ['3cc', '5cc', '10cc'], ["1's", "100's"], 'Surgical', 8],
  ['Glucometer Strip', 'Glucose Test Strip', 'Box', [''], ["25's", "50's"], 'Diabetes', 650],
  ['Digital Thermometer', 'Thermometer', 'Pcs', [''], ["1's"], 'Device', 350],
  ['Nebulizer Mask', 'Nebulizer Accessory', 'Pcs', ['Adult', 'Child'], ["1's"], 'Device', 180],
  ['Face Mask', 'Surgical Mask', 'Box', ['3-Ply'], ["50's"], 'Surgical', 120],
  ['Hand Sanitizer', 'Alcohol Sanitizer', 'Bottle', [''], ['100ml', '250ml', '500ml'], 'Antiseptic', 95],
  ['Volini', 'Diclofenac + Menthol', 'Gel', [''], ['15g', '30g', '50g'], 'Analgesic', 140],
  ['Moov', 'Counterirritant', 'Cream', [''], ['15g', '50g'], 'Analgesic', 85],
  ['Iodex', 'Methyl Salicylate', 'Balm', [''], ['20g', '40g'], 'Analgesic', 55],
  ['Vicks Vaporub', 'Camphor Menthol', 'Ointment', [''], ['25g', '50g'], 'Cold & Flu', 120],
  ['Strepsils', 'Amylmetacresol', 'Lozenge', ['Original', 'Honey Lemon', 'Cool'], ["24's"], 'ENT', 140],
  ['Halls', 'Menthol Lozenge', 'Pack', [''], ["9's"], 'ENT', 45],
  ['Halls XS', 'Menthol Lozenge', 'Pack', [''], ["20's"], 'ENT', 80],
  ['Codral', 'Paracetamol + Pseudoephedrine', 'Tab', ['Day', 'Night'], ["10's"], 'Cold & Flu', 95],
  ['Actifed', 'Triprolidine + Pseudoephedrine', 'Tab', [''], ["10's", "20's"], 'Cold & Flu', 55],
  ['Sudafed', 'Pseudoephedrine', 'Tab', ['60mg'], ["10's"], 'Cold & Flu', 85],
  ['Benylin', 'Guaifenesin', 'Syrup', [''], ['100ml', '200ml'], 'Respiratory', 160],
  ['Mucolite', 'Ambroxol', 'Tab', ['30mg'], ["10's"], 'Respiratory', 45],
  ['Ascoril', 'Guaifenesin + Terbutaline', 'Syrup', [''], ['100ml'], 'Respiratory', 95],
  ['Tixylix', 'Pholcodine', 'Syrup', [''], ['100ml'], 'Respiratory', 120],
  ['Phensedyl', 'Codeine + Promethazine', 'Syrup', [''], ['100ml'], 'Respiratory', 95],
  ['Sinecod', 'Butamirate', 'Syrup', [''], ['100ml', '200ml'], 'Respiratory', 180],
  ['Levozet', 'Levocetirizine', 'Tab', ['5mg'], ["10's"], 'Antihistamine', 55],
  ['Allegra', 'Fexofenadine', 'Tab', ['120mg', '180mg'], ["10's"], 'Antihistamine', 160],
  ['Claritin', 'Loratadine', 'Tab', ['10mg'], ["10's"], 'Antihistamine', 95],
  ['Aerius', 'Desloratadine', 'Tab', ['5mg'], ["10's"], 'Antihistamine', 180],
  ['Montair', 'Montelukast', 'Tab', ['4mg', '5mg', '10mg'], ["10's", "14's"], 'Respiratory', 140],
  ['Montiget', 'Montelukast', 'Tab', ['5mg', '10mg'], ["14's"], 'Respiratory', 120],
  ['Eziday', 'Montelukast', 'Tab', ['4mg', '5mg', '10mg'], ["14's"], 'Respiratory', 95],
  ['Rulide', 'Roxithromycin', 'Tab', ['150mg', '300mg'], ["10's"], 'Antibiotic', 140],
  ['Erythrocin', 'Erythromycin', 'Tab', ['250mg', '500mg'], ["10's"], 'Antibiotic', 65],
  ['Fucidin Tab', 'Fusidic Acid', 'Tab', ['250mg'], ["10's"], 'Antibiotic', 380],
  ['Nitrofurantoin', 'Nitrofurantoin', 'Cap', ['100mg'], ["10's"], 'Antibiotic', 55],
  ['Furadantin', 'Nitrofurantoin', 'Tab', ['100mg'], ["10's"], 'Antibiotic', 85],
  ['Macrobid', 'Nitrofurantoin', 'Cap', ['100mg'], ["10's"], 'Antibiotic', 220],
  ['Pyridium', 'Phenazopyridine', 'Tab', ['100mg'], ["10's"], 'Urology', 65],
  ['Citrosoda', 'Sodium Citrate', 'Granules', [''], ['120g'], 'Urology', 140],
  ['Ural', 'Urinary Alkalinizer', 'Sachet', [''], ["28's"], 'Urology', 320],
  ['Cranberry', 'Cranberry Extract', 'Cap', [''], ["30's"], 'Urology', 280],
  ['Fosamax', 'Alendronate', 'Tab', ['70mg'], ["4's"], 'Bone', 450],
  ['Bonviva', 'Ibandronate', 'Tab', ['150mg'], ["1's"], 'Bone', 980],
  ['Calcitriol', 'Calcitriol', 'Cap', ['0.25mcg'], ["30's"], 'Vitamin', 95],
  ['One Alpha', 'Alfacalcidol', 'Cap', ['0.25mcg', '1mcg'], ["30's"], 'Vitamin', 180],
  ['Rocaltrol', 'Calcitriol', 'Cap', ['0.25mcg'], ["30's"], 'Vitamin', 320],
  ['Evion', 'Vitamin E', 'Cap', ['200mg', '400mg'], ["30's"], 'Vitamin', 85],
  ['C-Rinse', 'Vitamin C', 'Tab', ['500mg', '1000mg'], ["20's"], 'Vitamin', 55],
  ['Redoxon', 'Vitamin C', 'Tab', ['1000mg'], ["15's"], 'Vitamin', 280],
  ['Berocca', 'Vitamin B + C', 'Tab', [''], ["15's"], 'Vitamin', 450],
  ['Centrum', 'Multivitamin', 'Tab', ['Adult', 'Silver'], ["30's", "60's"], 'Vitamin', 650],
  ['Supradyn', 'Multivitamin', 'Tab', [''], ["30's"], 'Vitamin', 380],
  ['Polybion', 'Vitamin B Complex', 'Syrup', [''], ['100ml'], 'Vitamin', 95],
  ['Zincat', 'Zinc Sulphate', 'Syrup', [''], ['60ml', '100ml'], 'Vitamin', 65],
  ['Zincol', 'Zinc', 'Tab', ['20mg'], ["10's"], 'Vitamin', 35],
  ['Ironorm', 'Iron Polymaltose', 'Syrup', [''], ['100ml'], 'Vitamin', 140],
  ['Fefol', 'Iron + Folic Acid', 'Cap', [''], ["30's"], 'Vitamin', 85],
  ['Iberet Folic', 'Iron + Vitamins', 'Tab', [''], ["30's"], 'Vitamin', 180],
  ['Sangobion', 'Iron + Multivitamin', 'Cap', [''], ["30's"], 'Vitamin', 160],
  ['Maltofer', 'Iron Polymaltose', 'Tab', ['100mg'], ["30's"], 'Vitamin', 220],
  ['Venofer', 'Iron Sucrose', 'Injection', ['100mg'], ['5ml'], 'Vitamin', 450],
  ['Eprex', 'Epoetin Alfa', 'Injection', ['2000IU', '4000IU'], ['PFS'], 'Hormone', 1800],
  ['Neupogen', 'Filgrastim', 'Injection', ['300mcg'], ['PFS'], 'Hormone', 4500],
  ['Avastin', 'Bevacizumab', 'Injection', ['100mg'], ['Vial'], 'Oncology', 28000],
  ['Herceptin', 'Trastuzumab', 'Injection', ['150mg'], ['Vial'], 'Oncology', 45000],
  ['Glivec', 'Imatinib', 'Tab', ['100mg', '400mg'], ["30's"], 'Oncology', 8500],
  ['Tarceva', 'Erlotinib', 'Tab', ['100mg', '150mg'], ["30's"], 'Oncology', 12000],
  ['Nexavar', 'Sorafenib', 'Tab', ['200mg'], ["60's"], 'Oncology', 28000],
  ['Sutent', 'Sunitinib', 'Cap', ['12.5mg', '25mg', '50mg'], ["28's"], 'Oncology', 35000],
  ['Revlimid', 'Lenalidomide', 'Cap', ['10mg', '25mg'], ["21's"], 'Oncology', 42000],
  ['Velcade', 'Bortezomib', 'Injection', ['3.5mg'], ['Vial'], 'Oncology', 38000],
  ['Taxol', 'Paclitaxel', 'Injection', ['100mg', '300mg'], ['Vial'], 'Oncology', 4500],
  ['Carboplatin', 'Carboplatin', 'Injection', ['150mg', '450mg'], ['Vial'], 'Oncology', 2800],
  ['Cisplatin', 'Cisplatin', 'Injection', ['50mg'], ['Vial'], 'Oncology', 650],
  ['Cyclophosphamide', 'Cyclophosphamide', 'Tab', ['50mg'], ["50's"], 'Oncology', 180],
  ['Tamoxifen', 'Tamoxifen', 'Tab', ['10mg', '20mg'], ["30's"], 'Oncology', 95],
  ['Anastrozole', 'Anastrozole', 'Tab', ['1mg'], ["30's"], 'Oncology', 450],
  ['Letrozole', 'Letrozole', 'Tab', ['2.5mg'], ["30's"], 'Oncology', 380],
  ['Exemestane', 'Exemestane', 'Tab', ['25mg'], ["30's"], 'Oncology', 650],
];

/** Extra generics to expand catalog with manufacturer-branded unique names */
const GENERICS = [
  ['Paracetamol', 'Tab', ['125mg', '250mg', '500mg', '650mg'], 'Analgesic', 12],
  ['Ibuprofen', 'Tab', ['200mg', '400mg', '600mg'], 'Analgesic', 25],
  ['Diclofenac Sodium', 'Tab', ['25mg', '50mg', '75mg', '100mg'], 'Analgesic', 18],
  ['Diclofenac Potassium', 'Tab', ['50mg'], 'Analgesic', 22],
  ['Naproxen', 'Tab', ['250mg', '500mg'], 'Analgesic', 35],
  ['Mefenamic Acid', 'Tab', ['250mg', '500mg'], 'Analgesic', 28],
  ['Aceclofenac', 'Tab', ['100mg'], 'Analgesic', 30],
  ['Ketorolac', 'Tab', ['10mg'], 'Analgesic', 40],
  ['Tramadol', 'Cap', ['50mg', '100mg'], 'Analgesic', 35],
  ['Meloxicam', 'Tab', ['7.5mg', '15mg'], 'Analgesic', 45],
  ['Piroxicam', 'Cap', ['10mg', '20mg'], 'Analgesic', 30],
  ['Celecoxib', 'Cap', ['100mg', '200mg'], 'Analgesic', 95],
  ['Etoricoxib', 'Tab', ['60mg', '90mg', '120mg'], 'Analgesic', 110],
  ['Aspirin', 'Tab', ['75mg', '100mg', '300mg'], 'Analgesic', 10],
  ['Cetirizine', 'Tab', ['10mg'], 'Antihistamine', 18],
  ['Levocetirizine', 'Tab', ['5mg'], 'Antihistamine', 25],
  ['Loratadine', 'Tab', ['10mg'], 'Antihistamine', 22],
  ['Desloratadine', 'Tab', ['5mg'], 'Antihistamine', 35],
  ['Fexofenadine', 'Tab', ['120mg', '180mg'], 'Antihistamine', 55],
  ['Chlorpheniramine', 'Tab', ['4mg'], 'Antihistamine', 8],
  ['Hydroxyzine', 'Tab', ['10mg', '25mg'], 'Antihistamine', 20],
  ['Montelukast', 'Tab', ['4mg', '5mg', '10mg'], 'Respiratory', 45],
  ['Salbutamol', 'Tab', ['2mg', '4mg'], 'Respiratory', 15],
  ['Salbutamol', 'Syrup', ['2mg/5ml'], 'Respiratory', 45],
  ['Ambroxol', 'Tab', ['30mg', '75mg'], 'Respiratory', 20],
  ['Ambroxol', 'Syrup', ['15mg/5ml', '30mg/5ml'], 'Respiratory', 55],
  ['Acetylcysteine', 'Sachet', ['200mg', '600mg'], 'Respiratory', 35],
  ['Theophylline', 'Tab', ['100mg', '200mg', '300mg'], 'Respiratory', 25],
  ['Aminophylline', 'Tab', ['100mg'], 'Respiratory', 18],
  ['Omeprazole', 'Cap', ['20mg', '40mg'], 'GI', 25],
  ['Esomeprazole', 'Cap', ['20mg', '40mg'], 'GI', 55],
  ['Pantoprazole', 'Tab', ['20mg', '40mg'], 'GI', 40],
  ['Rabeprazole', 'Tab', ['20mg'], 'GI', 45],
  ['Lansoprazole', 'Cap', ['15mg', '30mg'], 'GI', 50],
  ['Domperidone', 'Tab', ['10mg'], 'GI', 18],
  ['Metoclopramide', 'Tab', ['10mg'], 'GI', 12],
  ['Ondansetron', 'Tab', ['4mg', '8mg'], 'GI', 35],
  ['Ranitidine', 'Tab', ['150mg', '300mg'], 'GI', 15],
  ['Famotidine', 'Tab', ['20mg', '40mg'], 'GI', 18],
  ['Sucralfate', 'Tab', ['1g'], 'GI', 30],
  ['Hyoscine Butylbromide', 'Tab', ['10mg'], 'GI', 22],
  ['Mebeverine', 'Tab', ['135mg'], 'GI', 55],
  ['Loperamide', 'Cap', ['2mg'], 'GI', 15],
  ['Bisacodyl', 'Tab', ['5mg'], 'GI', 12],
  ['Lactulose', 'Syrup', ['3.35g/5ml'], 'GI', 65],
  ['Metronidazole', 'Tab', ['200mg', '400mg'], 'Antibiotic', 12],
  ['Tinidazole', 'Tab', ['500mg'], 'Antibiotic', 25],
  ['Amoxicillin', 'Cap', ['250mg', '500mg'], 'Antibiotic', 20],
  ['Amoxicillin + Clavulanate', 'Tab', ['375mg', '625mg', '1000mg'], 'Antibiotic', 85],
  ['Ampicillin', 'Cap', ['250mg', '500mg'], 'Antibiotic', 18],
  ['Cloxacillin', 'Cap', ['250mg', '500mg'], 'Antibiotic', 22],
  ['Flucloxacillin', 'Cap', ['250mg', '500mg'], 'Antibiotic', 45],
  ['Ciprofloxacin', 'Tab', ['250mg', '500mg', '750mg'], 'Antibiotic', 35],
  ['Levofloxacin', 'Tab', ['250mg', '500mg', '750mg'], 'Antibiotic', 55],
  ['Moxifloxacin', 'Tab', ['400mg'], 'Antibiotic', 95],
  ['Ofloxacin', 'Tab', ['200mg', '400mg'], 'Antibiotic', 30],
  ['Norfloxacin', 'Tab', ['400mg'], 'Antibiotic', 28],
  ['Azithromycin', 'Tab', ['250mg', '500mg'], 'Antibiotic', 65],
  ['Clarithromycin', 'Tab', ['250mg', '500mg'], 'Antibiotic', 85],
  ['Erythromycin', 'Tab', ['250mg', '500mg'], 'Antibiotic', 30],
  ['Doxycycline', 'Cap', ['100mg'], 'Antibiotic', 25],
  ['Tetracycline', 'Cap', ['250mg', '500mg'], 'Antibiotic', 15],
  ['Cefixime', 'Cap', ['200mg', '400mg'], 'Antibiotic', 75],
  ['Cefuroxime', 'Tab', ['250mg', '500mg'], 'Antibiotic', 95],
  ['Cefadroxil', 'Cap', ['500mg'], 'Antibiotic', 45],
  ['Cephalexin', 'Cap', ['250mg', '500mg'], 'Antibiotic', 35],
  ['Cefpodoxime', 'Tab', ['100mg', '200mg'], 'Antibiotic', 85],
  ['Linezolid', 'Tab', ['600mg'], 'Antibiotic', 280],
  ['Clindamycin', 'Cap', ['150mg', '300mg'], 'Antibiotic', 65],
  ['Co-trimoxazole', 'Tab', ['400/80mg', '800/160mg'], 'Antibiotic', 15],
  ['Nitrofurantoin', 'Cap', ['100mg'], 'Antibiotic', 30],
  ['Fluconazole', 'Cap', ['50mg', '150mg', '200mg'], 'Antifungal', 25],
  ['Itraconazole', 'Cap', ['100mg'], 'Antifungal', 85],
  ['Ketoconazole', 'Tab', ['200mg'], 'Antifungal', 35],
  ['Terbinafine', 'Tab', ['250mg'], 'Antifungal', 95],
  ['Griseofulvin', 'Tab', ['250mg', '500mg'], 'Antifungal', 40],
  ['Acyclovir', 'Tab', ['200mg', '400mg', '800mg'], 'Antiviral', 30],
  ['Valacyclovir', 'Tab', ['500mg', '1000mg'], 'Antiviral', 180],
  ['Oseltamivir', 'Cap', ['75mg'], 'Antiviral', 450],
  ['Metformin', 'Tab', ['500mg', '850mg', '1000mg'], 'Diabetes', 12],
  ['Gliclazide', 'Tab', ['30mg', '60mg', '80mg'], 'Diabetes', 25],
  ['Glimepiride', 'Tab', ['1mg', '2mg', '3mg', '4mg'], 'Diabetes', 18],
  ['Glipizide', 'Tab', ['5mg', '10mg'], 'Diabetes', 15],
  ['Sitagliptin', 'Tab', ['50mg', '100mg'], 'Diabetes', 180],
  ['Vildagliptin', 'Tab', ['50mg'], 'Diabetes', 140],
  ['Empagliflozin', 'Tab', ['10mg', '25mg'], 'Diabetes', 220],
  ['Dapagliflozin', 'Tab', ['5mg', '10mg'], 'Diabetes', 200],
  ['Pioglitazone', 'Tab', ['15mg', '30mg'], 'Diabetes', 35],
  ['Acarbose', 'Tab', ['25mg', '50mg'], 'Diabetes', 45],
  ['Amlodipine', 'Tab', ['2.5mg', '5mg', '10mg'], 'Cardiac', 15],
  ['Losartan', 'Tab', ['25mg', '50mg', '100mg'], 'Cardiac', 25],
  ['Valsartan', 'Tab', ['80mg', '160mg'], 'Cardiac', 55],
  ['Telmisartan', 'Tab', ['20mg', '40mg', '80mg'], 'Cardiac', 45],
  ['Olmesartan', 'Tab', ['20mg', '40mg'], 'Cardiac', 65],
  ['Candesartan', 'Tab', ['8mg', '16mg'], 'Cardiac', 70],
  ['Irbesartan', 'Tab', ['150mg', '300mg'], 'Cardiac', 60],
  ['Ramipril', 'Tab', ['2.5mg', '5mg', '10mg'], 'Cardiac', 30],
  ['Enalapril', 'Tab', ['5mg', '10mg', '20mg'], 'Cardiac', 18],
  ['Lisinopril', 'Tab', ['5mg', '10mg', '20mg'], 'Cardiac', 22],
  ['Perindopril', 'Tab', ['4mg', '8mg'], 'Cardiac', 55],
  ['Captopril', 'Tab', ['25mg', '50mg'], 'Cardiac', 15],
  ['Bisoprolol', 'Tab', ['2.5mg', '5mg', '10mg'], 'Cardiac', 25],
  ['Atenolol', 'Tab', ['25mg', '50mg', '100mg'], 'Cardiac', 12],
  ['Metoprolol', 'Tab', ['25mg', '50mg', '100mg'], 'Cardiac', 20],
  ['Carvedilol', 'Tab', ['3.125mg', '6.25mg', '12.5mg', '25mg'], 'Cardiac', 28],
  ['Nebivolol', 'Tab', ['2.5mg', '5mg'], 'Cardiac', 55],
  ['Propranolol', 'Tab', ['10mg', '40mg', '80mg'], 'Cardiac', 15],
  ['Atorvastatin', 'Tab', ['10mg', '20mg', '40mg', '80mg'], 'Cardiac', 35],
  ['Rosuvastatin', 'Tab', ['5mg', '10mg', '20mg', '40mg'], 'Cardiac', 45],
  ['Simvastatin', 'Tab', ['10mg', '20mg', '40mg'], 'Cardiac', 25],
  ['Pravastatin', 'Tab', ['10mg', '20mg', '40mg'], 'Cardiac', 40],
  ['Fenofibrate', 'Tab', ['160mg', '200mg'], 'Cardiac', 55],
  ['Gemfibrozil', 'Tab', ['300mg', '600mg'], 'Cardiac', 45],
  ['Ezetimibe', 'Tab', ['10mg'], 'Cardiac', 85],
  ['Clopidogrel', 'Tab', ['75mg'], 'Cardiac', 55],
  ['Aspirin Enteric', 'Tab', ['75mg', '100mg'], 'Cardiac', 12],
  ['Warfarin', 'Tab', ['1mg', '3mg', '5mg'], 'Cardiac', 18],
  ['Furosemide', 'Tab', ['20mg', '40mg'], 'Cardiac', 10],
  ['Spironolactone', 'Tab', ['25mg', '50mg', '100mg'], 'Cardiac', 15],
  ['Hydrochlorothiazide', 'Tab', ['12.5mg', '25mg'], 'Cardiac', 8],
  ['Indapamide', 'Tab', ['1.5mg', '2.5mg'], 'Cardiac', 25],
  ['Isosorbide Mononitrate', 'Tab', ['20mg', '30mg', '60mg'], 'Cardiac', 22],
  ['Digoxin', 'Tab', ['0.125mg', '0.25mg'], 'Cardiac', 18],
  ['Amiodarone', 'Tab', ['100mg', '200mg'], 'Cardiac', 45],
  ['Alprazolam', 'Tab', ['0.25mg', '0.5mg', '1mg'], 'CNS', 15],
  ['Bromazepam', 'Tab', ['1.5mg', '3mg', '6mg'], 'CNS', 20],
  ['Diazepam', 'Tab', ['2mg', '5mg', '10mg'], 'CNS', 12],
  ['Clonazepam', 'Tab', ['0.5mg', '1mg', '2mg'], 'CNS', 18],
  ['Lorazepam', 'Tab', ['1mg', '2mg'], 'CNS', 22],
  ['Zolpidem', 'Tab', ['5mg', '10mg'], 'CNS', 45],
  ['Escitalopram', 'Tab', ['5mg', '10mg', '20mg'], 'CNS', 55],
  ['Sertraline', 'Tab', ['50mg', '100mg'], 'CNS', 65],
  ['Fluoxetine', 'Cap', ['20mg'], 'CNS', 40],
  ['Paroxetine', 'Tab', ['20mg'], 'CNS', 55],
  ['Venlafaxine', 'Cap', ['37.5mg', '75mg', '150mg'], 'CNS', 85],
  ['Duloxetine', 'Cap', ['30mg', '60mg'], 'CNS', 110],
  ['Mirtazapine', 'Tab', ['15mg', '30mg'], 'CNS', 70],
  ['Amitriptyline', 'Tab', ['10mg', '25mg', '50mg'], 'CNS', 12],
  ['Quetiapine', 'Tab', ['25mg', '50mg', '100mg', '200mg'], 'CNS', 45],
  ['Olanzapine', 'Tab', ['2.5mg', '5mg', '10mg'], 'CNS', 55],
  ['Risperidone', 'Tab', ['1mg', '2mg', '3mg', '4mg'], 'CNS', 40],
  ['Haloperidol', 'Tab', ['5mg', '10mg'], 'CNS', 15],
  ['Sodium Valproate', 'Tab', ['200mg', '500mg'], 'CNS', 35],
  ['Carbamazepine', 'Tab', ['200mg', '400mg'], 'CNS', 25],
  ['Lamotrigine', 'Tab', ['25mg', '50mg', '100mg'], 'CNS', 55],
  ['Levetiracetam', 'Tab', ['250mg', '500mg', '1000mg'], 'CNS', 85],
  ['Phenytoin', 'Tab', ['100mg'], 'CNS', 18],
  ['Gabapentin', 'Cap', ['100mg', '300mg', '400mg'], 'CNS', 35],
  ['Pregabalin', 'Cap', ['75mg', '150mg', '300mg'], 'CNS', 65],
  ['Baclofen', 'Tab', ['10mg', '25mg'], 'CNS', 25],
  ['Tizanidine', 'Tab', ['2mg', '4mg'], 'CNS', 30],
  ['Eperisone', 'Tab', ['50mg'], 'CNS', 45],
  ['Levothyroxine', 'Tab', ['25mcg', '50mcg', '75mcg', '100mcg', '125mcg'], 'Hormone', 12],
  ['Carbimazole', 'Tab', ['5mg'], 'Hormone', 20],
  ['Prednisolone', 'Tab', ['5mg', '20mg'], 'Steroid', 10],
  ['Dexamethasone', 'Tab', ['0.5mg', '4mg'], 'Steroid', 12],
  ['Methylprednisolone', 'Tab', ['4mg', '16mg'], 'Steroid', 35],
  ['Betamethasone', 'Tab', ['0.5mg'], 'Steroid', 15],
  ['Hydrocortisone', 'Tab', ['10mg', '20mg'], 'Steroid', 18],
  ['Allopurinol', 'Tab', ['100mg', '300mg'], 'Gout', 15],
  ['Colchicine', 'Tab', ['0.5mg'], 'Gout', 20],
  ['Febuxostat', 'Tab', ['40mg', '80mg'], 'Gout', 85],
  ['Methotrexate', 'Tab', ['2.5mg', '10mg'], 'Rheumatology', 25],
  ['Hydroxychloroquine', 'Tab', ['200mg'], 'Rheumatology', 55],
  ['Leflunomide', 'Tab', ['10mg', '20mg'], 'Rheumatology', 120],
  ['Sulfasalazine', 'Tab', ['500mg'], 'Rheumatology', 35],
  ['Alendronate', 'Tab', ['70mg'], 'Bone', 85],
  ['Ibandronate', 'Tab', ['150mg'], 'Bone', 180],
  ['Risedronate', 'Tab', ['35mg'], 'Bone', 140],
  ['Calcium Carbonate', 'Tab', ['500mg', '1000mg'], 'Vitamin', 15],
  ['Calcium + Vitamin D3', 'Tab', ['500/200', '600/400'], 'Vitamin', 25],
  ['Vitamin D3', 'Tab', ['1000IU', '5000IU', '50000IU'], 'Vitamin', 20],
  ['Vitamin D3', 'Injection', ['200000IU', '600000IU'], 'Vitamin', 85],
  ['Folic Acid', 'Tab', ['5mg'], 'Vitamin', 5],
  ['Vitamin B12', 'Tab', ['500mcg'], 'Vitamin', 12],
  ['Vitamin B Complex', 'Tab', ['Forte'], 'Vitamin', 15],
  ['Iron Polymaltose', 'Tab', ['100mg'], 'Vitamin', 35],
  ['Ferrous Sulphate', 'Tab', ['200mg'], 'Vitamin', 8],
  ['Zinc Sulphate', 'Tab', ['20mg'], 'Vitamin', 10],
  ['Multivitamin', 'Tab', ['Adult'], 'Vitamin', 25],
  ['Ascorbic Acid', 'Tab', ['500mg', '1000mg'], 'Vitamin', 12],
  ['Vitamin E', 'Cap', ['200mg', '400mg'], 'Vitamin', 25],
  ['Omega-3', 'Cap', ['1000mg'], 'Vitamin', 55],
  ['Glucosamine', 'Tab', ['500mg', '1500mg'], 'Bone', 65],
  ['Chondroitin', 'Cap', ['400mg'], 'Bone', 85],
  ['Sildenafil', 'Tab', ['50mg', '100mg'], 'Urology', 45],
  ['Tadalafil', 'Tab', ['5mg', '10mg', '20mg'], 'Urology', 55],
  ['Tamsulosin', 'Cap', ['0.4mg'], 'Urology', 45],
  ['Alfuzosin', 'Tab', ['10mg'], 'Urology', 65],
  ['Finasteride', 'Tab', ['1mg', '5mg'], 'Urology', 55],
  ['Dutasteride', 'Cap', ['0.5mg'], 'Urology', 95],
  ['Flavoxate', 'Tab', ['200mg'], 'Urology', 40],
  ['Tolterodine', 'Tab', ['2mg', '4mg'], 'Urology', 85],
  ['Solifenacin', 'Tab', ['5mg', '10mg'], 'Urology', 110],
  ['Betahistine', 'Tab', ['8mg', '16mg', '24mg'], 'ENT', 35],
  ['Cinnarizine', 'Tab', ['25mg', '75mg'], 'ENT', 18],
  ['Dimenhydrinate', 'Tab', ['50mg'], 'ENT', 12],
  ['Xylometazoline', 'Nasal Spray', ['0.05%', '0.1%'], 'ENT', 45],
  ['Oxymetazoline', 'Nasal Drops', ['0.025%', '0.05%'], 'ENT', 35],
  ['Ciprofloxacin', 'Eye Drops', ['0.3%'], 'Ophthalmic', 35],
  ['Moxifloxacin', 'Eye Drops', ['0.5%'], 'Ophthalmic', 85],
  ['Tobramycin', 'Eye Drops', ['0.3%'], 'Ophthalmic', 55],
  ['Chloramphenicol', 'Eye Drops', ['0.5%'], 'Ophthalmic', 25],
  ['Timolol', 'Eye Drops', ['0.25%', '0.5%'], 'Ophthalmic', 45],
  ['Latanoprost', 'Eye Drops', ['0.005%'], 'Ophthalmic', 180],
  ['Artificial Tears', 'Eye Drops', ['0.5%'], 'Ophthalmic', 65],
  ['Clotrimazole', 'Cream', ['1%'], 'Dermatology', 35],
  ['Miconazole', 'Cream', ['2%'], 'Dermatology', 40],
  ['Terbinafine', 'Cream', ['1%'], 'Dermatology', 85],
  ['Ketoconazole', 'Cream', ['2%'], 'Dermatology', 55],
  ['Betamethasone', 'Cream', ['0.1%'], 'Dermatology', 40],
  ['Hydrocortisone', 'Cream', ['1%'], 'Dermatology', 30],
  ['Clobetasol', 'Cream', ['0.05%'], 'Dermatology', 45],
  ['Mometasone', 'Cream', ['0.1%'], 'Dermatology', 65],
  ['Fusidic Acid', 'Cream', ['2%'], 'Dermatology', 75],
  ['Mupirocin', 'Ointment', ['2%'], 'Dermatology', 95],
  ['Adapalene', 'Gel', ['0.1%'], 'Dermatology', 120],
  ['Tretinoin', 'Cream', ['0.025%', '0.05%'], 'Dermatology', 95],
  ['Benzoyl Peroxide', 'Gel', ['2.5%', '5%'], 'Dermatology', 55],
  ['Permethrin', 'Cream', ['5%'], 'Dermatology', 65],
  ['Lindane', 'Lotion', ['1%'], 'Dermatology', 35],
  ['Povidone Iodine', 'Solution', ['10%'], 'Antiseptic', 40],
  ['Chlorhexidine', 'Solution', ['0.2%', '4%'], 'Antiseptic', 45],
  ['Hydrogen Peroxide', 'Solution', ['3%', '6%'], 'Antiseptic', 20],
  ['Dydrogesterone', 'Tab', ['10mg'], 'Gynecology', 120],
  ['Medroxyprogesterone', 'Tab', ['5mg', '10mg'], 'Gynecology', 35],
  ['Norethisterone', 'Tab', ['5mg'], 'Gynecology', 25],
  ['Clomiphene', 'Tab', ['50mg'], 'Gynecology', 55],
  ['Letrozole', 'Tab', ['2.5mg'], 'Gynecology', 85],
  ['Tranexamic Acid', 'Tab', ['250mg', '500mg'], 'Hematology', 35],
  ['Vitamin K', 'Tab', ['10mg'], 'Hematology', 15],
  ['Folic Acid + Iron', 'Tab', [''], 'Vitamin', 18],
  ['ORS WHO', 'Sachet', ['20.5g'], 'GI', 10],
  ['Activated Charcoal', 'Tab', ['250mg'], 'GI', 15],
  ['Simethicone', 'Tab', ['40mg', '80mg'], 'GI', 18],
  ['Antacid', 'Tab', ['Aluminium + Magnesium'], 'GI', 12],
  ['Ispaghula Husk', 'Sachet', ['3.5g', '5g'], 'GI', 25],
  ['Senna', 'Tab', ['7.5mg'], 'GI', 12],
  ['Glycerin Suppository', 'Suppository', ['Adult', 'Child'], 'GI', 20],
  ['Bisacodyl Suppository', 'Suppository', ['5mg', '10mg'], 'GI', 25],
  ['Probiotic', 'Cap', ['5 Billion', '10 Billion'], 'GI', 85],
  ['Saccharomyces Boulardii', 'Cap', ['250mg'], 'GI', 95],
  ['Racecadotril', 'Sachet', ['10mg', '30mg'], 'GI', 45],
  ['Nitazoxanide', 'Tab', ['500mg'], 'Antibiotic', 55],
  ['Albendazole', 'Tab', ['400mg'], 'Anthelmintic', 15],
  ['Mebendazole', 'Tab', ['100mg', '500mg'], 'Anthelmintic', 12],
  ['Pyrantel Pamoate', 'Suspension', ['250mg/5ml'], 'Anthelmintic', 35],
  ['Ivermectin', 'Tab', ['6mg', '12mg'], 'Anthelmintic', 45],
  ['Primaquine', 'Tab', ['7.5mg', '15mg'], 'Antimalarial', 20],
  ['Chloroquine', 'Tab', ['250mg'], 'Antimalarial', 15],
  ['Artemether + Lumefantrine', 'Tab', ['20/120mg', '80/480mg'], 'Antimalarial', 85],
  ['Quinine', 'Tab', ['300mg'], 'Antimalarial', 35],
  ['Doxycycline Malaria', 'Cap', ['100mg'], 'Antimalarial', 25],
];

const PACK_BY_FORM = {
  Tab: ["10's", "14's", "20's", "28's", "30's"],
  Cap: ["10's", "14's", "20's", "28's", "30's"],
  Syrup: ['60ml', '100ml', '120ml'],
  Suspension: ['60ml', '100ml'],
  Cream: ['15g', '20g', '30g'],
  Gel: ['15g', '30g'],
  Ointment: ['15g', '20g'],
  Lotion: ['50ml', '100ml'],
  'Eye Drops': ['5ml', '10ml'],
  'Ear Drops': ['5ml', '8ml'],
  'Nasal Spray': ['10ml', '15ml'],
  'Nasal Drops': ['10ml'],
  Injection: ['1ml', '2ml', 'Vial'],
  Infusion: ['100ml', '500ml'],
  Inhaler: ['120md', '200md'],
  Sachet: ["1's", "10's", "20's"],
  Powder: ['100g', '200g', '400g'],
  Solution: ['50ml', '100ml', '250ml'],
  Lozenge: ["12's", "24's"],
  Suppository: ["5's", "10's"],
  Shampoo: ['60ml', '100ml'],
  Pcs: ["1's"],
  Pack: ["1's"],
  Roll: ["1's"],
  Box: ["1's"],
  Bottle: ['100ml', '250ml'],
  Granules: ['100g', '120g'],
};

function escapeCsv(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function unitsPerPack(packSize, form) {
  const m = String(packSize).match(/(\d+)\s*'?s\b/i);
  if (m) return Number(m[1]);
  if (['Tab', 'Cap', 'Lozenge'].includes(form)) return 10;
  return '';
}

function unitFor(form) {
  if (['Syrup', 'Suspension', 'Solution', 'Lotion', 'Shampoo', 'Infusion'].includes(form)) return 'Bottle';
  if (['Cream', 'Gel', 'Ointment'].includes(form)) return 'Tube';
  if (['Eye Drops', 'Ear Drops', 'Nasal Spray', 'Nasal Drops'].includes(form)) return 'Bottle';
  if (form === 'Inhaler') return 'Inhaler';
  if (form === 'Injection') return 'Vial';
  if (form === 'Sachet') return 'Sachet';
  if (form === 'Suppository') return 'Pack';
  if (['Tab', 'Cap', 'Lozenge'].includes(form)) return 'Pack';
  return 'Pcs';
}

function priceTriplet(baseTrade, idx) {
  const trade = Math.max(5, Math.round(baseTrade * (0.85 + (idx % 7) * 0.04)));
  const mrp = Math.round(trade * (1.25 + (idx % 5) * 0.05));
  const wholesale = Math.round(trade + (mrp - trade) * 0.45);
  return { trade, mrp, wholesale };
}

function skuFor(i) {
  return `MED${String(i).padStart(5, '0')}`;
}

function addRow(rows, seen, row) {
  const key = row.name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key || seen.has(key)) return false;
  seen.add(key);
  rows.push(row);
  return true;
}

function buildRows() {
  const rows = [];
  const seen = new Set();
  let seq = 1;

  // 1) Branded catalog — pack in name so each packing is a unique SKU
  for (const [brand, generic, form, strengths, packs, category, baseTrade] of BRANDED) {
    for (const strength of strengths) {
      for (const pack of packs) {
        const strengthPart = strength ? ` ${strength}` : '';
        const name = `${brand}${strengthPart} ${form} ${pack}`.replace(/\s+/g, ' ').trim();
        const company =
          BRAND_COMPANY[brand] || MANUFACTURERS[(seq + brand.length) % MANUFACTURERS.length];
        const { trade, mrp, wholesale } = priceTriplet(baseTrade, seq);
        addRow(rows, seen, {
          name,
          genericName: generic,
          company,
          packSize: pack,
          unitsPerPack: unitsPerPack(pack, form),
          unit: unitFor(form),
          sku: skuFor(seq),
          barcode: '',
          barcodeAlt: '',
          category,
          location: '',
          costPrice: trade,
          sellingPrice: mrp,
          wholesalePrice: wholesale,
          reorderLevel: 10,
        });
        seq += 1;
        if (rows.length >= TARGET) return rows;
      }
    }
  }

  // 2) Manufacturer + generic expansions (unique names)
  let mIdx = 0;
  const oralExtraPacks = ["6's", "8's", "12's", "15's", "16's", "24's", "50's", "60's", "90's", "100's"];
  for (const [generic, form, strengths, category, baseTrade] of GENERICS) {
    const packs = [...(PACK_BY_FORM[form] || ["10's"])];
    if (['Tab', 'Cap'].includes(form)) {
      for (const p of oralExtraPacks) {
        if (!packs.includes(p)) packs.push(p);
      }
    }
    for (const strength of strengths) {
      for (let p = 0; p < packs.length && rows.length < TARGET; p++) {
        const company = MANUFACTURERS[mIdx % MANUFACTURERS.length];
        mIdx += 1;
        const pack = packs[p];
        const shortCo = company.replace(/\s+(Pharma|Labs|Company|Ltd).*$/i, '').trim();
        const strengthPart = strength ? ` ${strength}` : '';
        const name = `${shortCo} ${generic}${strengthPart} ${form} ${pack}`
          .replace(/\s+/g, ' ')
          .trim();
        const { trade, mrp, wholesale } = priceTriplet(baseTrade, seq);
        const ok = addRow(rows, seen, {
          name,
          genericName: generic,
          company,
          packSize: pack,
          unitsPerPack: unitsPerPack(pack, form),
          unit: unitFor(form),
          sku: skuFor(seq),
          barcode: '',
          barcodeAlt: '',
          category,
          location: '',
          costPrice: trade,
          sellingPrice: mrp,
          wholesalePrice: wholesale,
          reorderLevel: 10,
        });
        if (ok) seq += 1;
      }
    }
  }

  // 4) Last resort: numbered OTC / surgical variants
  const fillers = [
    ['Surgical Gloves', 'Latex Gloves', 'Pcs', 'Surgical', 25, ['Small', 'Medium', 'Large']],
    ['Disposable Cap', 'Surgical Cap', 'Pcs', 'Surgical', 5, ['Blue', 'Green', 'White']],
    ['IV Cannula', 'IV Cannula', 'Pcs', 'Surgical', 35, ['18G', '20G', '22G', '24G']],
    ['Urine Bag', 'Urine Collection Bag', 'Pcs', 'Surgical', 55, ['Adult', 'Child']],
    ['Nebulizer Cup', 'Nebulizer Chamber', 'Pcs', 'Device', 120, ['Adult', 'Child']],
    ['BP Cuff', 'Blood Pressure Cuff', 'Pcs', 'Device', 450, ['Adult', 'Child', 'Large']],
    ['Pulse Oximeter', 'Pulse Oximeter', 'Pcs', 'Device', 1200, ['Fingertip']],
    ['Pregnancy Test', 'hCG Test Kit', 'Pcs', 'Device', 85, ['Strip', 'Cassette', 'Midstream']],
    ['Malaria Test', 'Malaria Rapid Test', 'Pcs', 'Device', 95, ['Pf/Pv']],
    ['COVID Antigen', 'COVID-19 Antigen Test', 'Pcs', 'Device', 350, ['Nasal']],
  ];
  let f = 0;
  while (rows.length < TARGET) {
    const [baseName, generic, form, category, baseTrade, variants] = fillers[f % fillers.length];
    const variant = variants[f % variants.length];
    const n = Math.floor(f / fillers.length) + 1;
    const name = `${baseName} ${variant} #${n}`;
    const company = MANUFACTURERS[f % MANUFACTURERS.length];
    const { trade, mrp, wholesale } = priceTriplet(baseTrade, seq);
    const ok = addRow(rows, seen, {
      name,
      genericName: generic,
      company,
      packSize: "1's",
      unitsPerPack: 1,
      unit: 'Pcs',
      sku: skuFor(seq),
      barcode: '',
      barcodeAlt: '',
      category,
      location: '',
      costPrice: trade,
      sellingPrice: mrp,
      wholesalePrice: wholesale,
      reorderLevel: 5,
    });
    if (ok) seq += 1;
    f += 1;
    if (f > TARGET * 3) break;
  }

  return rows.slice(0, TARGET);
}

function toCsv(rows) {
  const lines = [HEADERS.map(escapeCsv).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.name,
        r.genericName,
        r.company,
        r.packSize,
        r.unitsPerPack,
        r.unit,
        r.sku,
        r.barcode,
        r.barcodeAlt,
        r.category,
        r.location,
        r.costPrice,
        r.sellingPrice,
        r.wholesalePrice,
        r.reorderLevel,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\n') + '\n';
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const rows = buildRows();
if (rows.length !== TARGET) {
  console.error(`Expected ${TARGET} rows, got ${rows.length}`);
  process.exit(1);
}
const names = rows.map((r) => r.name.trim().toLowerCase());
const unique = new Set(names);
if (unique.size !== names.length) {
  console.error(`Duplicate names detected: ${names.length - unique.size}`);
  process.exit(1);
}
fs.writeFileSync(OUT_FILE, toCsv(rows), 'utf8');
console.log(`Wrote ${rows.length} unique medicines → ${OUT_FILE}`);
