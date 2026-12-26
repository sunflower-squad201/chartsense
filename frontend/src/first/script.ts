/**
 * Everything Sarita says in the first visit: shown in Hinglish, shown in English, and how she says the Hinglish.
 * Voices read Devanagari far better than Hinglish in English letters, so change both together.
 */
export type Line = readonly [hinglish: string, english: string, spoken?: string];

export const lines = {
  price: ['Yeh ek company ke share ka daam hai. Subah ₹100 tha.', 'This is the price of one company’s share. It was ₹100 in the morning.', 'यह एक कंपनी के शेयर का दाम है। सुबह सौ रुपये था।'],
  up: ['Dekho, upar gaya…', 'Look, up it went…', 'देखो, ऊपर गया…'],
  down: ['phir neeche… aur shaam ko ₹104.', 'then down… and ₹104 by evening.', 'फिर नीचे… और शाम को एक सौ चार रुपये।'],
  fold: ['Ab is poore din ko ek shape mein band kar dete hain.', 'Now let’s fold that whole day into one shape.', 'अब इस पूरे दिन को एक शेप में बंद कर देते हैं।'],
  candle: ['Bas. Isko candle kehte hain. Yeh ek din ki kahani hai.', 'That’s it. This is called a candle. It tells the story of one day.', 'बस। इसको कैंडल कहते हैं। यह एक दिन की कहानी है।'],
  open: ['Is din ko kheench ke kholo.', 'Drag the edges apart to look inside this day.', 'इस दिन को खींच के खोलो।'],
  halves: ['Din wahi hai. Bas paas se dekh rahe hain: do hisse, chaar-chaar ghante ke. Aur kheencho.', 'It’s the same day, just closer: two parts, four hours each. Keep pulling.', 'दिन वही है। बस पास से देख रहे हैं: दो हिस्से, चार-चार घंटे के। और खींचो।'],
  quarters: ['Ab chaar hisse, do-do ghante ke. Khaali candle matlab daam badha, bhari hui matlab gira.', 'Now four parts, two hours each. A hollow candle means price rose, a filled one means it fell.', 'अब चार हिस्से, दो-दो घंटे के। खाली कैंडल मतलब दाम बढ़ा, भरी हुई मतलब गिरा।'],
  join: ['Ab wapas jod do.', 'Now push it back together.', 'अब वापस जोड़ दो।'],
  timeframes: ['Phir se ek din. 1D, 4H aur 2H bas yahi karte hain: wahi din, chhote ya bade tukdon mein.', 'One day again. That’s all 1D, 4H and 2H do: the same day, in bigger or smaller pieces.', 'फिर से एक दिन। वन डे, फ़ोर आवर और टू आवर बस यही करते हैं: वही दिन, छोटे या बड़े टुकड़ों में।'],
  more: ['Ab aur din dekhte hain.', 'Now let’s watch more days.', 'अब और दिन देखते हैं।'],
  turn: ['Gira… aur yahan se wapas upar.', 'It fell… and turned back up from here.', 'गिरा… और यहाँ से वापस ऊपर।'],
  again: ['Phir gira. Lagbhag usi jagah se phir upar.', 'Fell again. Turned up again, from almost the same place.', 'फिर गिरा। लगभग उसी जगह से फिर ऊपर।'],
  draw: ['Do baar jahan se price muda, us jagah pe ek box kheencho.', 'Drag a box over the place where price turned both times.', 'दो बार जहाँ से प्राइस मुड़ा, उस जगह पे एक बॉक्स खींचो।'],
  thinner: ['Jagah sahi hai, bas box thoda patla karo. Sirf wahan, jahan price muda.', 'Right place, but make the box thinner. Only where price turned.', 'जगह सही है, बस बॉक्स थोड़ा पतला करो। सिर्फ़ वहाँ, जहाँ प्राइस मुड़ा।'],
  lookAgain: ['Thoda aur dekho: sabse neeche wale do point, jahan se price upar gaya.', 'Look again: the two lowest points, where price went back up.', 'थोड़ा और देखो: सबसे नीचे वाले दो पॉइंट, जहाँ से प्राइस ऊपर गया।'],
  zone: ['Haan. Isko zone kehte hain: jahan price pehle bhi muda tha. Dobara mude, yeh pakka nahi hai.', 'Yes. This is a zone: a place where price turned before. It’s no promise that it will again.', 'हाँ। इसको ज़ोन कहते हैं: जहाँ प्राइस पहले भी मुड़ा था। दोबारा मुड़े, यह पक्का नहीं है।'],
  bought: ['Maan lo aapne yahan ek share kharida, ₹104 pe, is umeed mein ki price phir upar jayega.', 'Say you bought one share here at ₹104, hoping price goes up again.', 'मान लो आपने यहाँ एक शेयर ख़रीदा, एक सौ चार रुपये पे, इस उम्मीद में कि प्राइस फिर ऊपर जाएगा।'],
  whereStop: ['Par agar gira toh? Kis daam pe maan loge ki andaaza galat tha? Line ko wahan le jao.', 'But what if it falls? At what price would you accept the guess was wrong? Drag the line there.', 'पर अगर गिरा तो? किस दाम पे मान लोगे कि अंदाज़ा ग़लत था? लाइन को वहाँ ले जाओ।'],
  better: ['Haan, yeh behtar hai. Price yahan tak aaya, matlab zone toot gaya.', 'Yes, that’s better. If price gets here, the zone has broken.', 'हाँ, यह बेहतर है। प्राइस यहाँ तक आया, मतलब ज़ोन टूट गया।'],
  tooHigh: ['Yeh zone ke andar ya upar hai. Price yahan tak toh pehle bhi aake muda hai. Zone ke thoda neeche try karo?', 'This is inside or above the zone, where price has come before and turned. Try just below the zone?', 'यह ज़ोन के अंदर या ऊपर है। प्राइस यहाँ तक तो पहले भी आके मुड़ा है। ज़ोन के थोड़ा नीचे ट्राई करो?'],
  nextDay: ['Agla din aata hai…', 'The next day arrives…', 'अगला दिन आता है…'],
  calm: ['₹104 pe khula, ₹103 pe band. Theek hi lag raha hai, na?', 'Opened at ₹104, closed at ₹103. Looks fine, doesn’t it?', 'एक सौ चार पे खुला, एक सौ तीन पे बंद। ठीक ही लग रहा है, ना?'],
  tail: ['Bas neeche ek patli si poonch hai. Is din ko khol ke dekho.', 'There’s just a thin tail underneath. Open this day and look.', 'बस नीचे एक पतली सी पूँछ है। इस दिन को खोल के देखो।'],
  inside: ['Din theek dikh raha tha. Andar kahani kuch aur thi.', 'The day looked fine. Inside, it was another story.', 'दिन ठीक दिख रहा था। अंदर कहानी कुछ और थी।'],
  notAlways: ['Is baar price wapas aa gaya. Har baar nahi aata. Stop usi din ke liye hota hai.', 'This time price came back. It doesn’t always. The stop is for that day.', 'इस बार प्राइस वापस आ गया। हर बार नहीं आता। स्टॉप उसी दिन के लिए होता है।'],
  done: ['Aaj aapne ek candle padhi, ek zone dhoonda aur ek stop lagaya. Pehle din ke liye bahut hai.', 'Today you read a candle, found a zone and set a stop. That’s plenty for a first day.', 'आज आपने एक कैंडल पढ़ी, एक ज़ोन ढूँढा और एक स्टॉप लगाया। पहले दिन के लिए बहुत है।'],
} satisfies Record<string, Line>;

const rupees = (shown: string) => `${shown.replace('₹', '')} रुपये`;
export const stopSet = (stop: string, loss: string): Line => [
  `Isko stop loss kehte hain. ${stop} aaya toh share bik jayega. Nuksaan lagbhag ${loss}, usse bahut zyada nahi.`,
  `This is a stop loss. If price reaches ${stop}, the share is sold. You lose about ${loss}, not a lot more.`,
  `इसको स्टॉप लॉस कहते हैं। ${rupees(stop)} आया तो शेयर बिक जाएगा। नुक़सान लगभग ${rupees(loss)}, उससे बहुत ज़्यादा नहीं।`];
export const stopHit = (stop: string, loss: string): Line => [
  `Price ₹96 tak gira, toh aapka stop ${stop} pe lag gaya. Nuksaan lagbhag ${loss}. Stop ne apna kaam kiya.`,
  `Price fell to ₹96, so your stop at ${stop} was hit. You lost about ${loss}. The stop did its job.`,
  `प्राइस छियानवे रुपये तक गिरा, तो आपका स्टॉप ${rupees(stop)} पे लग गया। नुक़सान लगभग ${rupees(loss)}। स्टॉप ने अपना काम किया।`];
export const stopMissed = (stop: string, loss: string): Line => [
  `Price ₹96 tak gira, par aapka stop ${stop} pe tha, toh nahi laga. Badle mein, lagta toh nuksaan bhi bada hota: ${loss}.`,
  `Price fell to ₹96, but your stop was at ${stop}, so it wasn’t hit. The trade-off: a hit would have cost more, about ${loss}.`,
  `प्राइस छियानवे रुपये तक गिरा, पर आपका स्टॉप ${rupees(stop)} पे था, तो नहीं लगा। बदले में, लगता तो नुक़सान भी बड़ा होता: ${rupees(loss)}।`];
