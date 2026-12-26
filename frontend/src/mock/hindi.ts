/**
 * Hand-written Hindi standing in for the translation service, sentence by sentence, so one
 * non-English language can be judged end to end. Unknown sentences come back in English.
 */
const words: Record<string, string> = {
  // Home
  'New chat': 'नई बातचीत', 'Lessons': 'पाठ', 'Market workspace': 'मार्केट वर्कस्पेस', 'Recent': 'हाल की बातचीत',
  'Your questions are kept here, in this browser only.': 'आपके सवाल यहीं रखे जाते हैं, सिर्फ़ इसी ब्राउज़र में।',
  'Ask a follow-up': 'आगे पूछिए', 'Sarita is thinking…': 'Sarita सोच रही हैं…',
  'What is a candle?': 'कैंडल क्या होती है?', 'Why does price keep stopping at the same level?': 'कीमत बार-बार एक ही जगह क्यों रुकती है?',
  'How do I know when a trend is changing?': 'कैसे पता चले कि रुख बदल रहा है?',
  'That did not go through. Try again, or pick a lesson.': 'यह नहीं हो पाया। फिर से कोशिश कीजिए, या कोई पाठ चुनिए।',
  'What shall we practise today?': 'आज क्या सीखें?',
  "You don't need to know where to start.": 'कहाँ से शुरू करना है, यह पता होना ज़रूरी नहीं।',
  "Tell me what you're struggling with, in any language": 'किसी भी भाषा में बताइए, क्या समझ नहीं आ रहा',
  'Listening…': 'सुन रही हूँ…', 'Look': 'रंग', 'Start here': 'यहाँ से शुरू करें', 'Not built yet': 'अभी बना नहीं है',
  'Changing sides': 'बदलता रुख', 'The invisible ceiling': 'अनदेखी छत', 'The false breakout': 'झूठा ब्रेकआउट', 'Too messy to call': 'कुछ साफ़ नहीं', 'Worth waiting for': 'इंतज़ार की कीमत',
  'When a ceiling becomes a floor': 'जब छत ही फ़र्श बन जाए', 'Support and resistance': 'सपोर्ट और रेज़िस्टेंस', 'Failed breakouts': 'नाकाम ब्रेकआउट', 'Insufficient evidence': 'कम सबूत', 'Learning to wait': 'रुकना सीखना',
  'Starts from what a chart is.': 'शुरुआत यहाँ से कि चार्ट होता क्या है।',
  'Watch price come back to a spot where it used to turn around, then take over and make the call.': 'देखिए कीमत उसी जगह लौटती है जहाँ से पहले मुड़ती थी, फिर फ़ैसला आप कीजिए।',
  'That sounds like breakouts that do not last.': 'लगता है ब्रेकआउट टिकते नहीं, यही उलझन है।',
  'That sounds like price coming back to an old level.': 'लगता है बात पुराने लेवल पर लौटती कीमत की है।',
  'That sounds like timing, and knowing what to wait for.': 'लगता है बात सही समय की है, कि किस चीज़ का इंतज़ार करें।',
  'That sounds like charts with too much going on.': 'लगता है चार्ट में एक साथ बहुत कुछ दिख रहा है।',
  'That sounds like not knowing what to look for first.': 'लगता है समझ नहीं आता कि सबसे पहले क्या देखें।',
  'I could not match that to one lesson, so begin here.': 'इसके लिए कोई एक पाठ नहीं मिला, तो यहाँ से शुरू करें।',
  "That lesson isn't built yet.": 'वह पाठ अभी बना नहीं है।', 'This one is the closest you can play:': 'अभी इसके सबसे करीब यह पाठ है:', 'This lesson covers it:': 'यह पाठ इसी पर है:',
  'Language Sarita replies in': 'Sarita किस भाषा में जवाब दें', 'Works in this prototype': 'इस प्रोटोटाइप में चालू', 'Works once Sarvam is connected': 'Sarvam जुड़ने पर चालू',
  'Call Sarita': 'Sarita को कॉल करें', 'Rather talk it through?': 'बात करके समझना है?', 'Your first chart': 'आपका पहला चार्ट', 'Next lesson': 'अगला पाठ', 'Close': 'बंद करें',
  'New to charts? Start with one day.': 'चार्ट नए हैं? एक दिन से शुरू कीजिए।', 'Or ask anything': 'या कुछ भी पूछिए', 'Start': 'शुरू करें', 'Coming later': 'आगे आएँगे',
  // Welcome
  'Learn to read a price chart, starting from zero.': 'चार्ट पढ़ना सीखिए, बिल्कुल शुरू से।',
  'Sarita shows you, then you try. A wrong guess costs nothing here, because no real money is used.': 'पहले Sarita दिखाती हैं, फिर आप करके देखते हैं। यहाँ असली पैसा नहीं लगता, इसलिए ग़लत अंदाज़े से कोई नुकसान नहीं।',
  'Start with one day': 'एक दिन से शुरू करें', 'Go to your next lesson': 'अगले पाठ पर जाएँ', 'Look around first': 'पहले देख लेते हैं', 'How it works': 'यह कैसे काम करता है',
  'Learn': 'सीखिए', 'Sarita explains, you mark the chart, then you see what happened next.': 'Sarita समझाती हैं, आप चार्ट पर निशान लगाते हैं, फिर देखते हैं कि आगे क्या हुआ।', 'See the lessons': 'पाठ देखें',
  'Whenever you are stuck': 'जब भी कहीं अटकें', 'Ask Sarita': 'Sarita से पूछिए', 'Ask something': 'कुछ पूछिए',
  'Type it, say it or call her, in the language you think in.': 'लिखिए, बोलिए या कॉल कीजिए, उसी भाषा में जिसमें आप सोचते हैं।', 'Type it or say it, in the language you think in.': 'लिखिए या बोलिए, उसी भाषा में जिसमें आप सोचते हैं।',
  'When you feel ready': 'जब लगे कि अब तैयार हैं', 'Practise': 'अभ्यास कीजिए', 'Open the charts': 'चार्ट खोलें',
  'Open a full chart. Mark zones, plan a stop loss, then hide the later days and test yourself.': 'पूरा चार्ट खोलिए। ज़ोन बनाइए, स्टॉप लॉस तय कीजिए, फिर आगे के दिन छिपाकर ख़ुद को परखिए।',
  // Workspace
  'up on the day': 'आज ऊपर', 'down on the day': 'आज नीचे', 'Day': 'दिन', 'Week': 'हफ़्ता', 'Ask a question': 'सवाल पूछें', 'Why do you think so? Optional': 'आपको ऐसा क्यों लगता है? ज़रूरी नहीं',
  'Made-up share': 'काल्पनिक शेयर', 'Price': 'कीमत', 'Line': 'रेखा', 'Trend line': 'ट्रेंड रेखा', 'Zone': 'ज़ोन', 'Undo': 'वापस', 'Explore': 'देखें', 'Draw': 'बनाएँ', 'Undo last drawing': 'पिछला हटाएँ',
  'Synthetic data, not a real market': 'नकली डेटा, असली बाज़ार नहीं', 'Loading': 'लोड हो रहा है', 'Waiting for you': 'आपकी बारी का इंतज़ार', 'Lesson playing': 'पाठ चल रहा है', 'Lesson paused': 'पाठ रुका है', 'Finished': 'पूरा हुआ',
  'ended higher': 'ऊपर बंद', 'ended lower': 'नीचे बंद', 'days hidden': 'दिन छिपे', 'day hidden': 'दिन छिपा',
  'Minutes': 'मिनट', 'Hours': 'घंटे', 'Days': 'दिन', '15 minutes': '15 मिनट', '30 minutes': '30 मिनट', '1 hour': '1 घंटा', '2 hours': '2 घंटे', '4 hours': '4 घंटे', '1 day': '1 दिन', '1 week': '1 हफ़्ता',
  'Play': 'चलाएँ', 'Pause': 'रोकें', 'Ask': 'पूछें',
  'A price': 'एक कीमत', 'Same spot': 'वही जगह', 'Guess': 'अंदाज़ा', 'The clue': 'इशारा', 'Back down': 'वापसी', 'Draw a line': 'रेखा खींचें', 'Predict': 'अनुमान', 'Uncover': 'पर्दा हटाएँ', 'Result': 'नतीजा',
  // Instructor
  'Voice on': 'आवाज़ चालू', 'Voice off': 'आवाज़ बंद', 'Your question': 'आपका सवाल', 'Drawing': 'बना रहे हैं', 'Your turn': 'आपकी बारी', 'Paused. The chart is yours': 'रुका है। चार्ट अब आपका है', 'Watch': 'देखिए',
  'Click where it should end.': 'जहाँ ख़त्म करना है, वहाँ क्लिक करें।', 'Click the price you want to mark.': 'जिस कीमत को निशान लगाना है, वहाँ क्लिक करें।', 'Click where the zone should start.': 'ज़ोन जहाँ से शुरू हो, वहाँ क्लिक करें।', 'Click where the line should start.': 'रेखा जहाँ से शुरू हो, वहाँ क्लिक करें।',
  'One moment…': 'एक पल…', 'What is confusing?': 'क्या समझ नहीं आ रहा?', 'Ask in your own words.': 'अपने शब्दों में पूछिए।', 'Setting up the chart…': 'चार्ट तैयार हो रहा है…',
  'Keep watching': 'आगे देखें', 'Back to my turn': 'मेरी बारी पर लौटें', 'Ask anything': 'कुछ भी पूछें', 'Why? (optional)': 'क्यों? (ज़रूरी नहीं)', 'Speak': 'बोलें', 'Stop': 'रोकें',
  'It goes up': 'ऊपर जाएगी', 'It goes down': 'नीचे जाएगी', 'Show me where': 'दिखाइए कहाँ', 'Use this line': 'यही रेखा रखें', 'Keep it here anyway': 'फिर भी यहीं रखें',
  'Bounces up': 'उछलकर ऊपर जाएगी', 'Falls through': 'टूटकर नीचे जाएगी', 'Turns back down': 'मुड़कर नीचे आएगी', 'Breaks through': 'पार निकल जाएगी', 'Not sure': 'पक्का नहीं',
  'See what happens': 'देखें क्या होता है', 'Yes, still the same': 'हाँ, अब भी वही', 'No, changed my mind': 'नहीं, राय बदल गई', 'Changed my mind': 'राय बदली', 'Back': 'पीछे',
  'Keep going': 'आगे चलाएँ', 'One day at a time': 'एक-एक दिन', 'Start again': 'फिर से शुरू करें', 'Done': 'हो गया', 'See another ending': 'दूसरा अंत देखें',
  'Click here': 'यहाँ क्लिक करें', 'Your line': 'आपकी रेखा', 'Price keeps turning back here': 'कीमत यहीं से लौटती है',
  // Lesson
  'This is a price.': 'यह एक कीमत है।', 'Each bar is one day.': 'हर पट्टी एक दिन है।', 'Watch it climb to here.': 'देखिए, यह यहाँ तक चढ़ती है।',
  'It drops, then climbs back to almost the same spot.': 'यह गिरती है, फिर लगभग उसी जगह तक चढ़ आती है।',
  'It drops again, and now it is back at that spot.': 'फिर गिरी, और अब दोबारा उसी जगह पर है।', 'What happens next?': 'आगे क्या होगा?',
  "Let's see…": 'देखते हैं…', 'It went down this time.': 'इस बार नीचे गई।', 'Yes, down.': 'सही, नीचे गई।',
  'Price had already turned back here at 1 and 2.': 'कीमत 1 और 2 पर भी यहीं से लौटी थी।', 'That repeat is the clue.': 'यही दोहराव इशारा है।',
  'Later it pushed past that spot.': 'बाद में यह उस जगह को पार कर गई।', 'Now it is falling back towards it.': 'अब यह वापस उसी तरफ़ गिर रही है।', 'You take over from here.': 'यहाँ से आप सँभालिए।',
  'Mark that spot.': 'उस जगह पर निशान लगाइए।', 'Click along the tops of 1, 2 and 3 to draw a line.': '1, 2 और 3 की चोटियों पर क्लिक करके रेखा खींचिए।', 'Click anywhere along the tops of 1, 2 and 3.': '1, 2 और 3 की चोटियों पर कहीं भी क्लिक कीजिए।',
  'Find the spot where price kept climbing to and dropping from.': 'वह जगह ढूँढिए जहाँ कीमत बार-बार चढ़कर गिरी।', 'Click there to draw a line.': 'वहाँ क्लिक करके रेखा खींचिए।',
  'Good, that is your line.': 'बढ़िया, यह आपकी रेखा है।', 'Price is now coming down to it.': 'कीमत अब इसकी तरफ़ नीचे आ रही है।', 'Price is just below it.': 'कीमत इसके ठीक नीचे है।', 'What do you think it does next?': 'आपको क्या लगता है, आगे क्या होगा?',
  'Price passes straight through your line instead of stopping at it.': 'कीमत आपकी रेखा पर रुकती नहीं, सीधे निकल जाती है।', 'Price is not heading back to this spot.': 'कीमत इस जगह की तरफ़ नहीं लौट रही।',
  'Try moving it up, to the tops of 1, 2 and 3.': 'इसे ऊपर ले जाइए, 1, 2 और 3 की चोटियों तक।', 'Try moving it down, to the tops of 1, 2 and 3.': 'इसे नीचे लाइए, 1, 2 और 3 की चोटियों तक।',
  'Okay, your line stays.': 'ठीक है, आपकी रेखा यहीं रहेगी।', 'What do you think price does next?': 'आपको क्या लगता है, कीमत आगे क्या करेगी?',
  'Your answer is on the chart.': 'आपका जवाब चार्ट पर है।', 'Watch the hidden days open.': 'अब छिपे हुए दिन खुलते देखिए।',
  'Do you still think the same?': 'क्या आप अब भी वही सोचते हैं?', 'Okay.': 'ठीक है।', 'Keep going and see.': 'आगे बढ़िए और देखिए।', 'Okay, that is on the chart too.': 'ठीक है, यह भी चार्ट पर है।', 'Changing your mind for a reason is part of the skill.': 'वजह देखकर राय बदलना भी एक हुनर है।',
  'Price stopped here three times on the way up, so buyers may step in and push it up again.': 'ऊपर जाते हुए कीमत यहाँ तीन बार रुकी थी, तो ख़रीदार फिर आकर इसे ऊपर ले जा सकते हैं।', 'Or there may be too few of them, and it falls through.': 'या ख़रीदार कम हों, और यह नीचे टूट जाए।',
  'The chart gave you a reason, not a promise.': 'चार्ट ने आपको वजह दी, गारंटी नहीं।', 'See how the same chart could have ended another way.': 'देखिए, यही चार्ट किसी और तरह भी ख़त्म हो सकता था।',
  'Same chart, same prediction, but a different ending.': 'वही चार्ट, वही अनुमान, पर अंत अलग।', 'Uncover the days again.': 'दिन फिर से खोलिए।', 'Same chart, same prediction, two different endings.': 'वही चार्ट, वही अनुमान, दो अलग अंत।', 'Being right once does not prove your reason was good.': 'एक बार सही होने से यह साबित नहीं होता कि वजह सही थी।',
  'You were not sure.': 'आप पक्के नहीं थे।', 'Price never reached your line.': 'कीमत आपकी रेखा तक पहुँची ही नहीं।',
  // Answers
  'Hollow means price ended the day higher than it started.': 'खाली पट्टी यानी दिन के अंत में कीमत शुरुआत से ऊपर थी।', 'Solid means it ended lower.': 'भरी पट्टी यानी कीमत नीचे बंद हुई।',
  'The thin line shows how far price travelled that day.': 'पतली रेखा बताती है कि उस दिन कीमत कहाँ से कहाँ तक गई।', 'The thick part shows where it started and ended.': 'मोटा हिस्सा बताता है कि दिन कहाँ शुरू और कहाँ ख़त्म हुआ।',
  'Each bar is one day of price.': 'हर पट्टी एक दिन की कीमत है।', 'The further right, the newer.': 'जितना दाएँ, उतना नया।', 'The higher up, the more expensive.': 'जितना ऊपर, उतना महँगा।',
  'The line marks a price where things turned around before.': 'यह रेखा वह कीमत दिखाती है जहाँ से पहले रुख़ बदला था।', 'Traders call it a level.': 'ट्रेडर इसे लेवल कहते हैं।', 'It is worth watching, not a guarantee.': 'इस पर नज़र रखना ठीक है, पर यह गारंटी नहीं।',
  'These are the three times price climbed to almost the same spot and turned back.': 'इन तीन बार कीमत लगभग उसी जगह तक चढ़ी और लौट आई।',
  'I will not tell you what is hidden.': 'जो छिपा है, वह मैं नहीं बताऊँगा।', 'Look at what price did near this spot before, then make your own call.': 'देखिए कि इस जगह के पास कीमत ने पहले क्या किया, फिर फ़ैसला ख़ुद कीजिए।',
  'Press play and watch.': 'चलाएँ दबाइए और देखिए।', 'When it says "Your turn", the chart is yours.': 'जब "आपकी बारी" लिखा आए, तो चार्ट आपका है।', 'You can also pause and draw on it any time.': 'आप कभी भी रोककर इस पर बना सकते हैं।',
  'I only know a few answers in this prototype.': 'इस प्रोटोटाइप में मुझे कुछ ही जवाब आते हैं।', 'Try "What is a bar?" or "Why does the line matter?"': 'पूछकर देखिए: "पट्टी क्या है?" या "रेखा क्यों ज़रूरी है?"', 'Watch where each candle closes, not only how far it reached.': 'यह देखिए कि हर पट्टी कहाँ बंद हुई, सिर्फ़ यह नहीं कि कहाँ तक गई।',
};

const side = (s: string) => (s === 'above' ? 'ऊपर' : 'नीचे');
const patterns: [RegExp, (...m: string[]) => string][] = [
  [/^Step (\d+) of (\d+)$/, (_, a, b) => `${b} में से चरण ${a}`],
  [/^1 candle = (.+)$/, (_, n) => `1 पट्टी = ${words[n] ?? n}`],
  [/^Price ended the (day|week) ([\d.]+) (above|below) your line\.$/, (_, d, n, s) => `${d === 'day' ? 'दिन' : 'हफ़्ते'} के अंत में कीमत आपकी रेखा से ${n} ${side(s)} रही।`],
  [/^Price ended this day (above|below) your line\.$/, (_, s) => `इस दिन कीमत आपकी रेखा से ${side(s)} बंद हुई।`],
  [/^Price went (above|below) your line, but came back (above|below) it by the end of the day\.$/, (_, a, b) => `कीमत आपकी रेखा से ${side(a)} गई, पर दिन ख़त्म होते-होते ${side(b)} लौट आई।`],
  [/^It ended ([\d.]+) (above|below) it\.$/, (_, n, s) => `यह रेखा से ${n} ${side(s)} ख़त्म हुई।`],
  [/^(It did what you predicted: |It did the opposite of what you predicted: |This time )price (touched your line and bounced up|touched your line and turned back down|fell through your line|broke through your line), ending ([\d.]+) (above|below) it\.$/, (_, who, what, n, s) => {
    const lead = who.startsWith('It did what') ? 'आपका अनुमान सही निकला: ' : who.startsWith('It did the') ? 'आपके अनुमान से उल्टा हुआ: ' : 'इस बार ';
    const did = { 'touched your line and bounced up': 'कीमत रेखा छूकर ऊपर उछली', 'touched your line and turned back down': 'कीमत रेखा छूकर नीचे मुड़ी', 'fell through your line': 'कीमत रेखा तोड़कर नीचे गई', 'broke through your line': 'कीमत रेखा पार करके ऊपर गई' }[what];
    return `${lead}${did}, और उससे ${n} ${side(s)} ख़त्म हुई।`;
  }],
];

const one = (s: string): string | undefined => {
  if (words[s]) return words[s];
  for (const [re, make] of patterns) { const m = s.match(re); if (m) return make(...(m as unknown as string[])); }
  return undefined;
};
/**
 * Hand-checked Hindi for a whole line, or the line unchanged. All or nothing: a line where only some
 * sentences are known used to come back half Hindi, half English, and was then never sent to Sarvam.
 */
export const toHindi = (text: string): string => {
  const whole = one(text);
  if (whole !== undefined) return whole;
  const parts = text.split(/(?<=[.?!…"])\s+(?=[A-Z"])/).map((s) => one(s));
  return parts.length > 1 && parts.every((x) => x !== undefined) ? parts.join(' ') : text;
};

/** Rough stand-in for language detection: Devanagari, or common Hindi words typed in English letters. */
export const looksHindi = (text: string) =>
  /[\u0900-\u097F]/.test(text) || (text.toLowerCase().match(/\b(kya|hai|hain|nahi|nahin|mujhe|samajh|kaise|kahan|kyun|kyu|karna|karu|aata|mera|jaldi|aur|yeh|ye|ka|ki|mein|main)\b/g)?.length ?? 0) >= 2;
