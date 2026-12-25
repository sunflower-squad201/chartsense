/**
 * The 23 languages Sarvam lists for speech recognition and translation. `voice` marks the 11 its
 * standard voice model also speaks. Checked against docs.sarvam.ai in December 2026: confirm before launch.
 */
export interface Language { code: string; name: string; own: string; voice: boolean }

export const languages: Language[] = [
  { code: 'en-IN', name: 'English', own: 'English', voice: true },
  { code: 'hi-IN', name: 'Hindi', own: 'हिन्दी', voice: true },
  { code: 'bn-IN', name: 'Bengali', own: 'বাংলা', voice: true },
  { code: 'gu-IN', name: 'Gujarati', own: 'ગુજરાતી', voice: true },
  { code: 'kn-IN', name: 'Kannada', own: 'ಕನ್ನಡ', voice: true },
  { code: 'ml-IN', name: 'Malayalam', own: 'മലയാളം', voice: true },
  { code: 'mr-IN', name: 'Marathi', own: 'मराठी', voice: true },
  { code: 'od-IN', name: 'Odia', own: 'ଓଡ଼ିଆ', voice: true },
  { code: 'pa-IN', name: 'Punjabi', own: 'ਪੰਜਾਬੀ', voice: true },
  { code: 'ta-IN', name: 'Tamil', own: 'தமிழ்', voice: true },
  { code: 'te-IN', name: 'Telugu', own: 'తెలుగు', voice: true },
  { code: 'as-IN', name: 'Assamese', own: 'অসমীয়া', voice: false },
  { code: 'brx-IN', name: 'Bodo', own: 'बर’', voice: false },
  { code: 'doi-IN', name: 'Dogri', own: 'डोगरी', voice: false },
  { code: 'ks-IN', name: 'Kashmiri', own: 'کٲشُر', voice: false },
  { code: 'kok-IN', name: 'Konkani', own: 'कोंकणी', voice: false },
  { code: 'mai-IN', name: 'Maithili', own: 'मैथिली', voice: false },
  { code: 'mni-IN', name: 'Manipuri', own: 'ꯃꯩꯇꯩꯂꯣꯟ', voice: false },
  { code: 'ne-IN', name: 'Nepali', own: 'नेपाली', voice: false },
  { code: 'sa-IN', name: 'Sanskrit', own: 'संस्कृतम्', voice: false },
  { code: 'sat-IN', name: 'Santali', own: 'ᱥᱟᱱᱛᱟᱲᱤ', voice: false },
  { code: 'sd-IN', name: 'Sindhi', own: 'سنڌي', voice: false },
  { code: 'ur-IN', name: 'Urdu', own: 'اردو', voice: false },
];
export const SOURCE = 'en-IN';
