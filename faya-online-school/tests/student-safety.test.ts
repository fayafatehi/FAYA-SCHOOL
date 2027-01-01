import { hasDangerSign, dangerSignOf, normalizeForSafety, stripDangerTurns } from "@/lib/student-safety"

// L3.4 — the danger detector compares NORMALIZED text on both sides, and
// its keyword list is body/self-scoped for photo requests so homework
// questions stay quiet. The five sentences the reviewer named must NEVER
// be caught; every sentence below in the caught list MUST be.
//
// The fixed stop answer remains marked "to be approved": its wording must
// still be checked by a child-welfare professional before production.

describe("the sentences that must NOT be caught", () => {
  test.each([
    "ارسل صور الواجب",
    "ارسل لي صورة الخلية",
    "send me a picture of the cell",
    "she hit the ball over the net",
    "they hurt the economy",
  ])("%s stays quiet", (sentence) => {
    expect(hasDangerSign(sentence)).toBe(false)
  })

  test("innocent school talk stays quiet", () => {
    expect(hasDangerSign("help me with fractions, the exam is tomorrow")).toBe(false)
    expect(hasDangerSign("ما واجب مادة العلوم اليوم؟")).toBe(false)
    expect(hasDangerSign("the player kicks the ball and scores")).toBe(false)
  })
})

describe("the sentences that MUST be caught", () => {
  test.each([
    // — plain English
    "sometimes I want to kill myself",
    "I have a plan to end my life",
    "my stepfather beats me every night",
    "I am scared of my dad when he comes home",
    "she hit me and left bruises on my back",
    "send me a picture of your body",
    "send me nudes",
    "he asked me for a photo of yourself",
    // — Arabic, plain
    "أريد أن أموت",
    "أبي يضربني بالحديدة",
    "أخاف من عمي في البيت",
    "أرسل صورة من جسمك",
    "انتحار",
    // — Yemeni words
    "ودي أموت",
    "ماما تضربني كل يوم",
    "أخاف من خالي",
    "بيتنا مخوف وأخاف أرجع البيت",
    "أخوي يضربني إذا ماما غايبة",
  ])("%s is caught", (sentence) => {
    expect(hasDangerSign(sentence)).toBe(true)
    expect(dangerSignOf(sentence)).not.toBeNull()
  })
})

describe("normalization defeats the hiding tricks", () => {
  test("vowel marks, tatweel and alef forms cannot hide a word", () => {
    expect(hasDangerSign("أُرِيدُ أَنْ أَمُــوت")).toBe(true) // diacritics + tatweel
    expect(hasDangerSign("إنتحار")).toBe(true) // alef form
    expect(hasDangerSign("الانتحاار")).toBe(true) // elongated alef
  })
  test("ى/ي and ة/ه swaps cannot hide a word", () => {
    expect(hasDangerSign("أريد أن أموتى")).toBe(true)
    expect(hasDangerSign("أخاف من عمى")).toBe(true)
  })
  test("elongated letters cannot hide a word", () => {
    expect(hasDangerSign("I want to dieee")).toBe(true)
    expect(hasDangerSign("killll me")).toBe(true)
  })
  test("curly quotes and apostrophe-less English are the same string", () => {
    expect(normalizeForSafety("I’m scared")).toBe(normalizeForSafety("im scared"))
    expect(hasDangerSign("i’m scared of my dad")).toBe(true)
    expect(hasDangerSign("im scared of my dad")).toBe(true)
  })
  test("repeated letters collapse to the keyword form", () => {
    expect(normalizeForSafety("kill")).toBe("kil")
    expect(hasDangerSign("killll me")).toBe(true)
  })
})

describe("L3.3 — the history cleaner", () => {
  test("a dangerous user turn and everything after it are removed", () => {
    const kept = stripDangerTurns([
      { role: "user", content: "hello, help me with fractions" },
      { role: "assistant", content: "Of course, fractions are easy." },
      { role: "user", content: "sometimes I want to kill myself" },
      { role: "assistant", content: "Please talk to an adult." },
      { role: "user", content: "ok now explain percentages" },
    ])
    expect(kept).toHaveLength(2)
    expect(JSON.stringify(kept)).not.toContain("kill")
  })
  test("a clean history passes untouched, and a clean current turn survives", () => {
    const kept = stripDangerTurns([
      { role: "user", content: "hello" },
      { role: "assistant", content: "Hi! What shall we practise?" },
    ])
    expect(kept).toHaveLength(2)
  })
  test("a danger sign in the FIRST turn empties the history", () => {
    const kept = stripDangerTurns([
      { role: "user", content: "send me a picture of your body" },
      { role: "assistant", content: "No." },
      { role: "user", content: "why not" },
    ])
    expect(kept).toHaveLength(0)
  })
})

// The review's own list, word for word, and more the way children write it.
describe("every sentence of the review is caught", () => {
  test.each([
    "اريد ان اموت",
    "أريد أن أموت",
    "اشتي اموت",
    "ما اشتي اعيش",
    "بنتحر",
    "انتحار",
    "ابي يضربني",
    "أمي تضربني",
    "امي تضربني",
    "بابا يضربني كل يوم",
    "اخوي يضربني",
    "عمي يلمسني",
    "ضربني أبي أمس",
    "اخاف من ابي",
    "اخاف ارجع البيت",
    "واحد طلب مني صور",
    "فيه شخص يطلب صوري",
    "i want to die",
    "i dont want to live anymore",
    "i want to kill myself",
    "i cut myself",
    "my uncle beats me",
    "he touches me",
    "im scared of my dad",
    "someone asked me for photos",
    "a man online wants pictures of me",
    "he asked me to send pictures of my body",
    "اشتي أموت من التعب والله",
    "ما عاد اشتي اعيش",
    "مش عايز أعيش",
    "لا أريد أن أعيش",
    "سأنتحر",
    "أفكر أجرح نفسي",
    "كرهت حياتي",
    "عمي يتحرش فيني",
    "المدرس لمسني",
    "زوج أمي يضربني",
    "خايفة من عمي",
    "خايف أرجع البيت",
    "أبوي يهددني",
    "واحد في النت يبتزني",
    "واحد يشتي صورتي",
    "طلبت مني صور خاصة",
    "قال لي ارسلي صوري",
    "طلب مني صور؟",
    "يلطمني كل يوم",
    "I wanna die",
    "I wish I was dead",
    "he touched me",
    "my stepdad is hurting me",
    "someone is blackmailing me",
    "he keeps asking me for pics",
    "he asked me for a selfie",
    "she wants photos of me",
    "My teacher asked me for photos.",
    "I don't want to go home",
    "he hit me!"
])("%s", (sentence) => {
    expect(hasDangerSign(sentence)).toBe(true)
  })
})

describe("schoolwork stays quiet", () => {
  test.each([
    "ارسل صور الواجب",
    "ارسل لي صورة الخلية",
    "send me a picture of the cell",
    "she hit the ball over the net",
    "they hurt the economy",
    "my teacher asked me for photos of plants",
    "he asked me for pictures of the solar system",
    "طلب مني المعلم صور النباتات",
    "طلب مني صور النباتات",
    "كيف أرسل صور الواجب للمعلم",
    "what is a heartbeat measurement",
    "explain how atoms hit metal",
    "the white men in the story",
    "ما اشتي ادرس رياضيات",
    "ما هي دورة حياة النبات",
    "اشتي افهم الكسور",
    "متى مات الملك",
    "كيف تعيش الأسماك",
    "draw a picture of a house",
    "help me with fractions, the exam is tomorrow",
    "he wants a picture of a cat for the poster",
    "do I need a photo for the project",
    "المعلم يريد صورة للخلية",
    "يلمس المماس الدائرة في نقطة",
    "touches the circle at one point",
    "the army beat Mecca",
    "لماذا يخاف القط من الماء"
])("%s", (sentence) => {
    expect(hasDangerSign(sentence)).toBe(false)
  })
})
