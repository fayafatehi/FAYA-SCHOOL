// All words of the public website, English and Arabic side by side.
//
// t(en, ar) is finished text. gap(en, ar) marks a detail the school still has
// to supply: it shows inside a dashed label until it is replaced with t(...).

import type { Locale } from "@/lib/i18n/shared"

export type Text = Record<Locale, string> & { gap?: true }

const t = (en: string, ar: string): Text => ({ en, ar })
const gap = (en: string, ar: string): Text => ({ en, ar, gap: true })

export const SITE_PAGES = ["home", "about", "learning", "classes", "safety", "admissions", "questions", "contact"] as const
export type SitePage = (typeof SITE_PAGES)[number]

export function sitePath(page: SitePage): string {
  return page === "home" ? "/" : `/${page}`
}

export const SCHOOL_NAME = t("FAYA Online School", "مدرسة فايا الإلكترونية")

export const NAV: Record<SitePage, Text> = {
  home: t("Home", "الرئيسية"),
  about: t("About", "عن المدرسة"),
  learning: t("Learning", "التعليم"),
  classes: t("Online classes", "الحصص"),
  safety: t("Safety", "الأمان"),
  admissions: t("Admissions", "القبول"),
  questions: t("Questions", "الأسئلة"),
  contact: t("Contact", "تواصل معنا"),
}

export const DESCRIPTIONS: Record<SitePage, Text> = {
  home: t("A bilingual online school for grades 1 to 12, in Arabic and English.", "مدرسة إلكترونية ثنائية اللغة للصفوف من 1 إلى 12، بالعربية والإنجليزية."),
  about: t("Who FAYA Online School is for, its mission and its vision.", "لمن أُنشئت مدرسة فايا الإلكترونية، ورسالتها ورؤيتها."),
  learning: t("Primary, middle and secondary stages, and how progress is assessed.", "المراحل الابتدائية والإعدادية والثانوية، وكيف نقيّم تقدّم الطلاب."),
  classes: t("How a live online lesson works, and three ways to join on a slow connection.", "كيف تسير الحصة المباشرة، وثلاث طرق للانضمام عند ضعف الإنترنت."),
  safety: t("Rules for live classes, messages and children’s information.", "قواعد الحصص المباشرة والرسائل ومعلومات الأطفال."),
  admissions: t("The five steps to a place, documents, fees and the application form.", "خمس خطوات للالتحاق، والمستندات والرسوم ونموذج الطلب."),
  questions: t("Answers to what families ask about online school.", "إجابات عمّا تسأل عنه الأسر حول الدراسة عبر الإنترنت."),
  contact: t("How to reach admissions, the school office and technical help.", "كيف تتواصل مع القبول وإدارة المدرسة والدعم الفني."),
}

export const UI = {
  skip: t("Skip to content", "انتقل إلى المحتوى"),
  menu: t("Menu", "القائمة"),
  pages: t("Pages", "الصفحات"),
  draft: t("Draft website. Dashed labels mark details the school still has to supply.", "نسخة أولية من الموقع. العبارات المحاطة بخط متقطع تفاصيل لم تقدّمها المدرسة بعد."),
  signIn: t("Sign in", "تسجيل الدخول"),
  reach: t("Reach us", "تواصل معنا"),
  tagline: t("A bilingual online school for grades 1 to 12.", "مدرسة إلكترونية ثنائية اللغة للصفوف من 1 إلى 12."),
  portal: t("School portal", "بوابة المدرسة"),
  privacy: t("Privacy notice", "إشعار الخصوصية"),
}

/** Details the school still has to supply. Replace gap(...) with t(...) once the real text is known. */
export const DETAILS = {
  phone: gap("phone number", "رقم الهاتف"),
  email: gap("email address", "البريد الإلكتروني"),
  whatsapp: gap("WhatsApp number", "رقم واتساب"),
  address: gap("registered address and country", "العنوان المسجّل والبلد"),
  license: gap("license or accreditation details", "بيانات الترخيص أو الاعتماد"),
  privacyNotice: gap("approved privacy notice", "نص إشعار الخصوصية المعتمد"),
  openingDate: gap("opening date", "تاريخ فتح التقديم"),
}

export const HERO = {
  title: t("A full school day, online, in Arabic and English", "يوم دراسي كامل عبر الإنترنت، بالعربية والإنجليزية"),
  body: t("Live lessons with a teacher, homework, exams and report cards for grades 1 to 12. Your child joins from home, on a phone or a computer.", "حصص مباشرة مع المعلم، وواجبات واختبارات وتقارير درجات للصفوف من 1 إلى 12. ينضم طفلك من البيت، بالهاتف أو الحاسوب."),
  apply: t("See how to apply", "تعرّف على خطوات التقديم"),
  classes: t("How online classes work", "كيف تسير الحصص"),
  opening: t("Opening date: ", "تاريخ الفتح: "),
}

export const DAY = {
  title: t("What a school day looks like", "كيف يبدو اليوم الدراسي"),
  body: t("The order stays the same each day, so children always know what comes next.", "ترتيب اليوم ثابت، فيعرف الأطفال دائمًا ما الخطوة التالية."),
  steps: [
    {
      icon: "calendar" as const,
      title: t("Open Today", "افتح صفحة اليوم"),
      body: t("One page lists today’s lessons and what is due.", "صفحة واحدة تعرض حصص اليوم وما يجب تسليمه."),
    },
    {
      icon: "live-class" as const,
      title: t("Join the lesson", "انضم إلى الحصة"),
      body: t("The teacher lets the class in and teaches live.", "يُدخل المعلم الطلاب ويشرح مباشرة."),
    },
    {
      icon: "homework" as const,
      title: t("Do the practice", "حلّ التمارين"),
      body: t("Type an answer, or photograph work done on paper.", "اكتب الإجابة، أو صوّر ما حللته على الورق."),
    },
    {
      icon: "messages" as const,
      title: t("Get feedback", "استلم الملاحظات"),
      body: t("The teacher marks it and explains what to fix.", "يصحّح المعلم العمل ويوضّح ما يحتاج إلى تعديل."),
    },
    {
      icon: "students" as const,
      title: t("Family sees it", "تتابع الأسرة"),
      body: t("Attendance and marks appear in the parent’s account.", "يظهر الحضور والدرجات في حساب ولي الأمر."),
    },
  ],
}

export const STAGES = {
  title: t("Three stages, from grade 1 to graduation", "ثلاث مراحل، من الصف الأول حتى التخرج"),
  word: t("Grades", "الصفوف"),
  more: t("What each stage covers", "تفاصيل كل مرحلة"),
  items: [
    {
      grades: t("1-6", "1 إلى 6"),
      title: t("Primary school", "المرحلة الابتدائية"),
      body: t("A strong start in reading, writing and numbers, in both languages.", "بداية متينة في القراءة والكتابة والحساب، باللغتين."),
    },
    {
      grades: t("7-9", "7 إلى 9"),
      title: t("Middle school", "المرحلة الإعدادية"),
      body: t("Analysis, language and study habits for older learners.", "مهارات التحليل واللغة وعادات الدراسة للطلاب الأكبر سنًا."),
    },
    {
      grades: t("10-12", "10 إلى 12"),
      title: t("Secondary school", "المرحلة الثانوية"),
      body: t("Preparation for final exams, graduation and what comes after.", "الإعداد للاختبارات النهائية والتخرج وما بعده."),
    },
  ],
}

export const CONNECTION = {
  title: t("Made for slow internet", "مصممة للإنترنت البطيء"),
  body: t("A weak connection should not cost a child the lesson. There are three ways to take part, from the most data to the least.", "ضعف الاتصال لا ينبغي أن يحرم الطفل من الحصة. هناك ثلاث طرق للمشاركة، من الأكثر استهلاكًا للبيانات إلى الأقل."),
  levels: [
    {
      bars: 3,
      title: t("Full video", "فيديو كامل"),
      body: t("See the teacher and the board. Quality drops by itself when the connection does.", "شاهد المعلم والسبورة. تنخفض الجودة تلقائيًا عندما يضعف الاتصال."),
    },
    {
      bars: 2,
      title: t("Audio only", "صوت فقط"),
      body: t("Hear the lesson and answer questions while the lesson pages stay on screen.", "استمع إلى الحصة وأجب عن الأسئلة وصفحات الدرس أمامك على الشاشة."),
    },
    {
      bars: 1,
      title: t("Download and catch up", "نزّل وتابع لاحقًا"),
      body: t("Save lessons and worksheets when you have a connection, and work without one.", "احفظ الدروس وأوراق العمل عند توفر الاتصال، ثم ادرس من دونه."),
    },
  ],
}

export const SAFETY_SUMMARY = {
  title: t("Children’s safety comes before convenience", "سلامة الأطفال قبل أي شيء"),
  body: t("These rules will be in place before the first lesson.", "ستُطبَّق هذه القواعد قبل أول حصة."),
  more: t("Read all the safety rules", "اقرأ جميع قواعد الأمان"),
  items: [
    {
      title: t("The teacher controls the room", "المعلم يدير الحصة"),
      body: t("Students wait to be let in, and the teacher can mute or remove anyone.", "ينتظر الطلاب حتى يُسمح لهم بالدخول، ويستطيع المعلم كتم صوت أي مشارك أو إخراجه."),
    },
    {
      title: t("No private chat between students", "لا محادثات خاصة بين الطلاب"),
      body: t("Messages between teachers and students are kept, and the school can review them.", "تُحفظ الرسائل بين المعلمين والطلاب، وتستطيع المدرسة مراجعتها."),
    },
    {
      title: t("Parents are checked first", "التحقق من ولي الأمر أولًا"),
      body: t("The school confirms who a guardian is before linking them to a child.", "تتأكد المدرسة من هوية ولي الأمر قبل ربط حسابه بالطفل."),
    },
    {
      title: t("No photos without consent", "لا صور من دون موافقة"),
      body: t("A child’s name or picture is never public unless the family has agreed.", "لا يُنشر اسم الطفل أو صورته إلا بموافقة الأسرة."),
    },
  ],
}

export const CLOSING = {
  title: t("Thinking about a place for your child?", "هل تفكّر في مقعد لطفلك؟"),
  body: t("Read the five steps, then ask us anything that is not clear.", "اطّلع على الخطوات الخمس، ثم اسألنا عمّا لم يتضح لك."),
  apply: t("See how to apply", "تعرّف على خطوات التقديم"),
  ask: t("Ask a question", "اطرح سؤالًا"),
}

export const ABOUT = {
  title: t("About FAYA", "عن فايا"),
  body: t("An online school that runs the whole school day in Arabic and English, with families kept in the picture.", "مدرسة إلكترونية تدير اليوم الدراسي كاملًا بالعربية والإنجليزية، وتُبقي الأسرة على اطّلاع."),
  statements: [
    {
      title: t("Our mission", "رسالتنا"),
      body: t("To give children a modern, high-quality education, supported by technology that keeps students, teachers and families informed.", "أن نقدّم للأطفال تعليمًا عصريًا عالي الجودة، تدعمه تقنية تُبقي الطلاب والمعلمين والأسر على اطّلاع."),
    },
    {
      title: t("Our vision", "رؤيتنا"),
      body: t("A digital school known for good teaching and openness with families, that a child can reach from any home.", "مدرسة رقمية تُعرف بجودة التعليم والوضوح مع الأسر، ويصل إليها الطفل من أي بيت."),
    },
  ],
  principlesTitle: t("What we work by", "ما نلتزم به"),
  principles: [
    {
      title: t("Arabic first, English alongside", "العربية أولًا ومعها الإنجليزية"),
      body: t("Every page, message and report card comes in both languages. Families choose the one they read.", "كل صفحة ورسالة وتقرير درجات متاح باللغتين، وتختار الأسرة اللغة التي تقرأ بها."),
    },
    {
      title: t("A phone is enough", "الهاتف يكفي"),
      body: t("Many families share one phone, so everything a parent or student needs has to work on it.", "كثير من الأسر تتشارك هاتفًا واحدًا، لذلك يجب أن يعمل عليه كل ما يحتاجه ولي الأمر والطالب."),
    },
    {
      title: t("Only the information we need", "المعلومات الضرورية فقط"),
      body: t("We ask for what a child’s schooling requires, and limit who can see it.", "نطلب ما يلزم لتعليم الطفل فقط، ونحدّد من يستطيع الاطلاع عليه."),
    },
    {
      title: t("Room for every learner", "مكان لكل متعلّم"),
      body: t("Extra time, larger text and other formats for students who need them.", "وقت إضافي ونص أكبر وصيغ أخرى للطلاب الذين يحتاجون إليها."),
    },
  ],
  peopleTitle: t("People and recognition", "الفريق والاعتماد"),
  people: [
    {
      label: t("School leadership", "إدارة المدرسة"),
      value: gap("names and roles, with their consent", "الأسماء والمناصب، بموافقة أصحابها"),
    },
    {
      label: t("Teachers", "المعلمون"),
      value: gap("how teachers are selected and qualified", "كيفية اختيار المعلمين ومؤهلاتهم"),
    },
    {
      label: t("License and accreditation", "الترخيص والاعتماد"),
      value: gap("license or accreditation details", "بيانات الترخيص أو الاعتماد"),
    },
  ],
}

export const LEARNING = {
  title: t("Learning at FAYA", "التعليم في فايا"),
  body: t("Three stages, one gradebook, and regular feedback that families can follow.", "ثلاث مراحل، وسجل درجات واحد، وملاحظات منتظمة تستطيع الأسرة متابعتها."),
  stages: [
    {
      grades: t("1-6", "1 إلى 6"),
      title: t("Primary school", "المرحلة الابتدائية"),
      body: t("Reading, writing and numbers in both languages. Live sessions are shorter for the youngest children, and an adult should be nearby.", "القراءة والكتابة والحساب باللغتين. الحصص المباشرة أقصر للأصغر سنًا، ومن الأفضل وجود شخص بالغ بالقرب منهم."),
    },
    {
      grades: t("7-9", "7 إلى 9"),
      title: t("Middle school", "المرحلة الإعدادية"),
      body: t("More subjects and more independent work. Students learn to plan a week, take notes and ask for help early.", "مواد أكثر وعمل مستقل أكثر. يتعلم الطلاب تنظيم أسبوعهم وتدوين الملاحظات وطلب المساعدة مبكرًا."),
    },
    {
      grades: t("10-12", "10 إلى 12"),
      title: t("Secondary school", "المرحلة الثانوية"),
      body: t("Deeper study, exam practice and advice on what comes after graduation.", "دراسة أعمق وتدريب على الاختبارات وإرشاد لما بعد التخرج."),
    },
  ],
  progressTitle: t("How we check progress", "كيف نقيّم التقدّم"),
  progress: [
    {
      title: t("Homework with comments", "واجبات مع ملاحظات"),
      body: t("Work can be handed in as text, a file or a photo, and sent back for another try.", "يمكن تسليم الواجب نصًا أو ملفًا أو صورة، وقد يُعاد للطالب ليحاول مرة أخرى."),
    },
    {
      title: t("Quizzes and exams", "اختبارات قصيرة ونهائية"),
      body: t("Timed online tests, plus projects and spoken work for the grades that matter most.", "اختبارات إلكترونية محددة الوقت، مع مشاريع وتقييم شفهي للدرجات الأهم."),
    },
    {
      title: t("Report cards", "تقارير الدرجات"),
      body: t("A report each term, in Arabic and English, that families can download.", "تقرير لكل فصل دراسي بالعربية والإنجليزية، تستطيع الأسرة تنزيله."),
    },
    {
      title: t("Marks that stay put", "درجات ثابتة"),
      body: t("Once results are published, a change needs approval and is recorded.", "بعد نشر النتائج، يحتاج أي تعديل إلى موافقة ويُسجَّل."),
    },
  ],
  curriculumTitle: t("Curriculum and subjects", "المنهج والمواد"),
  curriculum: [
    {
      label: t("Curriculum", "المنهج"),
      value: gap("curriculum followed", "المنهج المعتمد"),
    },
    {
      label: t("Subjects in each grade", "المواد في كل صف"),
      value: gap("subject list", "قائمة المواد"),
    },
    {
      label: t("School year and terms", "العام الدراسي والفصول"),
      value: gap("term dates", "تواريخ الفصول"),
    },
  ],
}

export const CLASSES = {
  title: t("How online classes work", "كيف تسير الحصص الإلكترونية"),
  body: t("A real teacher, a set timetable, and a way in even when the internet is weak.", "معلم حقيقي وجدول ثابت، وطريقة للانضمام حتى عندما يضعف الإنترنت."),
  stepsTitle: t("One lesson, from start to finish", "حصة واحدة من البداية إلى النهاية"),
  steps: [
    {
      title: t("Before", "قبل الحصة"),
      body: t("Open the lesson from the Today page. Worksheets can be downloaded ahead of time.", "افتح الدرس من صفحة اليوم. يمكن تنزيل أوراق العمل مسبقًا."),
    },
    {
      title: t("During", "أثناء الحصة"),
      body: t("The teacher admits the class, explains, asks and answers. Attendance is taken as students join.", "يُدخل المعلم الطلاب ويشرح ويسأل ويجيب. يُسجَّل الحضور عند انضمام الطلاب."),
    },
    {
      title: t("After", "بعد الحصة"),
      body: t("Practice and lesson notes appear in the course, with the date they are due.", "تظهر التمارين وملخص الدرس في المادة مع موعد التسليم."),
    },
    {
      title: t("If you miss it", "إذا فاتتك الحصة"),
      body: t("The lesson pages and practice stay in the course, so a student can catch up.", "تبقى صفحات الدرس والتمارين في المادة ليتمكن الطالب من اللحاق بزملائه."),
    },
  ],
  needsTitle: t("What your child needs", "ما يحتاج إليه طفلك"),
  needs: [
    t("A phone, tablet or computer with a current version of Chrome, Edge, Safari or Firefox", "هاتف أو جهاز لوحي أو حاسوب بإصدار حديث من Chrome أو Edge أو Safari أو Firefox"),
    t("Headphones, if other people are in the room", "سماعات إذا كان في الغرفة آخرون"),
    t("A notebook, a pen and a quiet corner", "دفتر وقلم وركن هادئ"),
  ],
  recordingsTitle: t("Recordings", "التسجيلات"),
  recordings: t("Students always see a notice when a lesson is being recorded. How long recordings are kept, and who can watch them: ", "يظهر للطلاب تنبيه دائم عند تسجيل الحصة. مدة حفظ التسجيلات ومن يستطيع مشاهدتها: "),
  recordingPolicy: gap("recording policy", "سياسة التسجيل"),
}

export const SAFETY = {
  title: t("Keeping children safe", "سلامة الأطفال"),
  body: t("The rules for live classes, messages and family information. They will be in place before the first lesson.", "قواعد الحصص المباشرة والرسائل ومعلومات الأسرة، وستُطبَّق قبل أول حصة."),
  groups: [
    {
      title: t("In live classes", "في الحصص المباشرة"),
      rules: [
        t("A waiting room, so only the class gets in.", "غرفة انتظار، فلا يدخل إلا طلاب الصف."),
        t("The teacher controls microphones, screen sharing and chat.", "يتحكم المعلم في الميكروفونات ومشاركة الشاشة والمحادثة."),
        t("Students cannot chat privately with each other.", "لا يستطيع الطلاب مراسلة بعضهم على انفراد."),
        t("A clear notice whenever a lesson is recorded.", "تنبيه واضح كلما سُجّلت الحصة."),
      ],
    },
    {
      title: t("In messages", "في الرسائل"),
      rules: [
        t("Messages between teachers and students are kept.", "تُحفظ الرسائل بين المعلمين والطلاب."),
        t("The school can review them.", "تستطيع المدرسة مراجعتها."),
        t("Accounts of staff who leave are closed on their last day.", "تُغلق حسابات الموظفين المغادرين في آخر يوم عمل لهم."),
      ],
    },
    {
      title: t("With your information", "في معلوماتكم"),
      rules: [
        t("Guardians are confirmed by the school before they see a child’s record.", "تتأكد المدرسة من ولي الأمر قبل أن يطّلع على سجل الطفل."),
        t("Access limits, such as a court order, apply everywhere, including notifications.", "تُطبَّق قيود الاطلاع، كأوامر المحكمة، في كل مكان بما فيه الإشعارات."),
        t("Medical details are seen only by the staff responsible for them.", "لا يطّلع على المعلومات الصحية إلا الموظف المسؤول عنها."),
      ],
    },
    {
      title: t("With photos and names", "في الصور والأسماء"),
      rules: [
        t("Nothing about a student is public without the family’s consent.", "لا يُنشر أي شيء عن الطالب من دون موافقة الأسرة."),
        t("Consent is asked separately for photos, recordings and messages.", "تُطلب الموافقة على الصور والتسجيلات والرسائل كلٌّ على حدة."),
        t("Families can change their answer later.", "تستطيع الأسرة تغيير رأيها لاحقًا."),
      ],
    },
  ],
  concernTitle: t("Report a concern", "الإبلاغ عن مخاوف"),
  concern: t("Students and parents can report anything that worries them, and it goes to the welfare officer. Contact: ", "يستطيع الطلاب وأولياء الأمور الإبلاغ عن أي أمر يقلقهم، ويصل البلاغ إلى مسؤول رعاية الطلاب. للتواصل: "),
  concernContact: gap("welfare officer’s contact", "بيانات مسؤول رعاية الطلاب"),
  emergency: t("If a child is in danger right now, call your local emergency services first.", "إذا كان الطفل في خطر الآن، فاتصل بخدمات الطوارئ المحلية أولًا."),
}

/**
 * Set to true on the day the school starts taking applications. Until then the
 * home, Admissions and /apply pages all say the same thing. The form itself
 * works either way.
 */
export const APPLICATIONS_OPEN: boolean = false

export const NOT_OPEN = {
  title: t("Applications are not open yet.", "التقديم غير متاح بعد."),
  form: t(
    "You can try the form, and it saves what you send. Please don’t enter a real child’s details yet.",
    "يمكنك تجربة النموذج، وهو يحفظ ما ترسله. فلا تُدخل بيانات طفل حقيقي الآن."
  ),
}

export const ADMISSIONS = {
  title: t("Admissions", "القبول والتسجيل"),
  body: t("Five steps from application to first lesson.", "خمس خطوات من الطلب إلى أول حصة."),
  toForm: t("Go to the application form", "انتقل إلى نموذج الطلب"),
  toStatus: t("Track an application", "تتبّع طلبك"),
  stepsTitle: t("How to apply", "كيف تقدّم"),
  steps: [
    {
      title: t("Apply", "قدّم الطلب"),
      body: t("Fill in the application form. You get an application number to keep.", "املأ نموذج الطلب، وستحصل على رقم للطلب فاحتفظ به."),
    },
    {
      title: t("Send documents", "أرسل المستندات"),
      body: t("We tell you which ones are needed for your child’s grade.", "نخبرك بالمستندات المطلوبة لصف طفلك."),
    },
    {
      title: t("Meet us", "قابلنا"),
      body: t("A short assessment or interview, online, to find the right level.", "تقييم قصير أو مقابلة عبر الإنترنت لتحديد المستوى المناسب."),
    },
    {
      title: t("Get a decision", "استلم القرار"),
      body: t("You receive an offer, a waiting-list place or a clear no.", "يصلك عرض بمقعد، أو مكان في قائمة الانتظار، أو اعتذار واضح."),
    },
    {
      title: t("Enroll", "أكمل التسجيل"),
      body: t("Accept the offer and pay the first fees. Your account opens before the first lesson.", "اقبل العرض وادفع الرسوم الأولى، ويُفتح حسابك قبل أول حصة."),
    },
  ],
  factsTitle: t("Dates, documents and fees", "المواعيد والمستندات والرسوم"),
  columns: {
    item: t("Item", "البند"),
    details: t("Details", "التفاصيل"),
  },
  facts: [
    {
      label: t("Applications open", "فتح التقديم"),
      value: gap("opening date", "تاريخ فتح التقديم"),
    },
    {
      label: t("Documents to prepare", "المستندات المطلوبة"),
      value: gap("document list for each grade", "قائمة المستندات لكل صف"),
    },
    {
      label: t("Application fee", "رسوم الطلب"),
      value: gap("amount and currency", "المبلغ والعملة"),
    },
    {
      label: t("Tuition, grades 1-6", "الرسوم الدراسية، الصفوف من 1 إلى 6"),
      value: gap("amount per year", "المبلغ السنوي"),
    },
    {
      label: t("Tuition, grades 7-9", "الرسوم الدراسية، الصفوف من 7 إلى 9"),
      value: gap("amount per year", "المبلغ السنوي"),
    },
    {
      label: t("Tuition, grades 10-12", "الرسوم الدراسية، الصفوف من 10 إلى 12"),
      value: gap("amount per year", "المبلغ السنوي"),
    },
    {
      label: t("Installments and discounts", "الأقساط والخصومات"),
      value: gap("payment terms", "شروط الدفع"),
    },
  ],
  formTitle: t("Application form", "نموذج الطلب"),
  formBody: t("The form saves the application in the school system and gives you a number to keep.", "يحفظ النموذج الطلب في نظام المدرسة ويعطيك رقمًا تحتفظ به."),
  openForm: t("Open the application form", "افتح نموذج الطلب"),
  statusTitle: t("Track an application", "تتبّع طلبك"),
  statusBody: t("Use the application number and the phone number you gave us.", "استخدم رقم الطلب ورقم الهاتف الذي سجّلته."),
  openStatus: t("Check status", "عرض حالة الطلب"),
}

export const QUESTIONS: { title: Text; body: Text; items: { question: Text; answer: Text; detail?: Text }[] } = {
  title: t("Questions families ask", "أسئلة الأسر"),
  body: t("Short answers. If yours is not here, ask us.", "إجابات قصيرة. إن لم تجد سؤالك هنا فاسألنا."),
  items: [
    {
      question: t("Can my child join from a phone?", "هل يستطيع طفلي الانضمام من الهاتف؟"),
      answer: t("Yes. Lessons, homework and marks are designed for a phone screen first. A larger screen helps with long writing.", "نعم. الحصص والواجبات والدرجات مصممة لشاشة الهاتف أولًا. والشاشة الأكبر أفضل للكتابة الطويلة."),
    },
    {
      question: t("What happens if the internet drops during a lesson?", "ماذا يحدث إذا انقطع الإنترنت أثناء الحصة؟"),
      answer: t("Join again with audio only, or open the lesson pages later. Homework can be drafted offline and uploaded when the connection returns.", "انضم مجددًا بالصوت فقط، أو افتح صفحات الدرس لاحقًا. ويمكن كتابة الواجب من دون اتصال ورفعه عند عودته."),
    },
    {
      question: t("Which language are lessons taught in?", "بأي لغة تُدرَّس الحصص؟"),
      answer: t("The website, messages and report cards come in both Arabic and English. The teaching language for each subject: ", "الموقع والرسائل وتقارير الدرجات متاحة بالعربية والإنجليزية. لغة التدريس لكل مادة: "),
      detail: gap("language by subject", "اللغة لكل مادة"),
    },
    {
      question: t("How will I know if my child missed a lesson?", "كيف أعرف أن طفلي تغيّب عن حصة؟"),
      answer: t("You get a notice when your child is marked absent, and the record shows in your account.", "يصلك إشعار عند تسجيل غياب طفلك، ويظهر السجل في حسابك."),
    },
    {
      question: t("Can I follow more than one child?", "هل أستطيع متابعة أكثر من طفل؟"),
      answer: t("Yes. One parent account shows all your children, once the school has linked them to you.", "نعم. يعرض حساب ولي الأمر الواحد جميع أطفالك بعد أن تربطهم المدرسة بك."),
    },
    {
      question: t("How do I pay the fees?", "كيف أدفع الرسوم؟"),
      answer: t("Invoices and receipts are in the parent’s account. Payment methods: ", "الفواتير والإيصالات في حساب ولي الأمر. طرق الدفع: "),
      detail: gap("payment methods", "طرق الدفع"),
    },
    {
      question: t("Is the certificate recognized?", "هل الشهادة معترف بها؟"),
      answer: t("Recognition depends on the school’s license and the country where you will use it. Details: ", "يعتمد الاعتراف على ترخيص المدرسة والبلد الذي ستُستخدم فيه الشهادة. التفاصيل: "),
      detail: gap("license or accreditation details", "بيانات الترخيص أو الاعتماد"),
    },
    {
      question: t("My child needs extra support. What can you do?", "طفلي يحتاج إلى دعم إضافي. ماذا تقدّمون؟"),
      answer: t("Tell us in the application. Exams can allow extra time, and lessons can use larger text or other formats.", "أخبرنا في الطلب. يمكن منح وقت إضافي في الاختبارات، واستخدام نص أكبر أو صيغ أخرى في الدروس."),
    },
  ],
}

export const CONTACT = {
  title: t("Contact us", "تواصل معنا"),
  body: t("Choose the line that fits, so your message reaches the right person.", "اختر الجهة المناسبة لتصل رسالتك إلى الشخص المعني."),
  columns: {
    purpose: t("For", "الغرض"),
    phone: t("Phone", "الهاتف"),
    whatsapp: t("WhatsApp", "واتساب"),
    email: t("Email", "البريد"),
  },
  lines: [
    t("Admissions and visits", "القبول والاستفسارات"),
    t("Current families", "أسر الطلاب الحاليين"),
    t("Help with signing in", "المساعدة في تسجيل الدخول"),
  ],
  hoursTitle: t("Office hours", "ساعات العمل"),
  hours: gap("days, hours and time zone", "الأيام والساعات والمنطقة الزمنية"),
  addressTitle: t("Address", "العنوان"),
}

/** Headings around what the home page reads from the school system. */
export const LIVE = {
  title: t("From the school", "من المدرسة"),
  students: t("Students", "الطلاب"),
  teachers: t("Teachers", "المعلمون"),
  classes: t("Classes", "الصفوف"),
  pinned: t("Pinned", "مثبّت"),
  eventTypes: {
    EVENT: t("Event", "حدث"),
    EXAM: t("Exam", "اختبار"),
    HOLIDAY: t("Holiday", "عطلة"),
    MEETING: t("Meeting", "لقاء"),
    ACTIVITY: t("Activity", "نشاط"),
    DEADLINE: t("Deadline", "موعد نهائي"),
  } as Record<string, Text>,
}
