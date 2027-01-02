// Every sentence the import and the take-back say about a row, in both
// languages side by side. The server answers with the code and its values
// (and the English sentence, for the API); the screen shows the sentence in
// the reader's language. No sentence repeats a person's name.

export type NoteParams = Record<string, string | number>

const TEXTS = {
  // The file and its columns
  COLUMN_MISSING: { en: "The required column is missing", ar: "العمود المطلوب غير موجود" },
  EXAMPLE_ROW: { en: "This is the template's example row: replace it with real data", ar: "هذا صف المثال في القالب: استبدله ببيانات حقيقية" },
  EMPTY: { en: "This cell is empty", ar: "هذه الخلية فارغة" },
  TOO_LONG: { en: "The text is longer than {max} characters", ar: "النص أطول من {max} حرفاً" },
  TOO_SHORT: { en: "The text is too short", ar: "النص قصير جداً" },
  // Values
  DATE_EMPTY: { en: "The date is empty", ar: "التاريخ فارغ" },
  DATE_SHAPE: { en: "The date is not in 2013-04-05, 05/04/2013 or 5-4-2013 shape (day first)", ar: "التاريخ ليس بصيغة 2013-04-05 أو 05/04/2013 أو 5-4-2013 (اليوم أولاً)" },
  DATE_UNREAL: { en: "{value} is not a real date", ar: "{value} ليس تاريخاً صحيحاً" },
  DATE_RANGE: { en: "A date of birth cannot be in the future", ar: "لا يمكن أن يكون تاريخ الميلاد في المستقبل" },
  GENDER: { en: "The gender is not MALE, FEMALE, M, F, ذكر or أنثى", ar: "الجنس ليس ذكر أو أنثى أو MALE أو FEMALE أو M أو F" },
  PHONE_DESTROYED: { en: "Excel destroyed this phone (a form like 9.67771E+11): make the column text and type the digits again", ar: "أتلف إكسل هذا الرقم (مثل 9.67771E+11): اجعل العمود نصاً واكتب الأرقام من جديد" },
  PHONE_SHAPE: { en: "This is not a phone number of 7 to 15 digits", ar: "هذا ليس رقم هاتف من 7 إلى 15 رقماً" },
  EMAIL: { en: "This is not an email address", ar: "هذا ليس بريداً إلكترونياً" },
  NUMBER_EMPTY: { en: "The number is empty", ar: "الرقم فارغ" },
  NUMBER_SHAPE: { en: "This is not a number", ar: "هذا ليس رقماً" },
  NUMBER_WHOLE: { en: "This is not a whole number", ar: "هذا ليس عدداً صحيحاً" },
  DECIMALS: { en: "The amount carries more than two decimals", ar: "في المبلغ أكثر من خانتين عشريتين" },
  BETWEEN: { en: "The number must be between {min} and {max}", ar: "يجب أن يكون الرقم بين {min} و{max}" },
  YES_NO: { en: "The value is not yes or no", ar: "القيمة ليست نعم أو لا" },
  RELATIONSHIP: { en: "The relationship is not father, mother or other", ar: "صلة القرابة ليست أب أو أم أو أخرى" },
  FREQUENCY: { en: "How often is not ONE_TIME, MONTHLY, TERM or ANNUAL", ar: "الدورية ليست مرة واحدة أو شهرياً أو فصلياً أو سنوياً" },
  // What the school has
  NO_GRADE: { en: "No grade {value} exists in the school", ar: "لا يوجد صف {value} في المدرسة" },
  NO_YEAR: { en: "No school year is named {value}", ar: "لا يوجد عام دراسي باسم {value}" },
  NO_STAFF_NUMBER: { en: "No staff member carries the number {value}", ar: "لا يوجد موظف بالرقم {value}" },
  NO_DEPARTMENT: { en: "The department does not exist: make it under Staff first", ar: "القسم غير موجود: أضفه أولاً من صفحة الموظفين" },
  NO_CLASS_NAMED: { en: "No class named {value} in the active school year", ar: "لا يوجد فصل باسم {value} في العام الدراسي الحالي" },
  TWO_CLASSES_NAMED: { en: "Two classes carry the name {value}: rename one of them first", ar: "يوجد فصلان باسم {value}: غيّر اسم أحدهما أولاً" },
  NO_CHILD_NUMBER: { en: "No child carries the number {value}", ar: "لا يوجد طالب بالرقم {value}" },
  CLASS_FULL: { en: "The class {value} is full ({capacity} seats, {taken} taken, {before} rows before this one)", ar: "الفصل {value} ممتلئ (المقاعد {capacity}، المشغول {taken}، وقبل هذا الصف {before})" },
  OTHER_AMOUNT: { en: "This grade already has {old} for this fee, and the file says {new}", ar: "لهذا الصف مبلغ {old} لهذا الرسم، والملف يقول {new}" },
  OTHER_FEE_IN_FILE: { en: "The same code has another name or another frequency in line {line}", ar: "للرمز نفسه اسم آخر أو دورية أخرى في السطر {line}" },
  TWICE: { en: "The same record is in line {line} already", ar: "السجل نفسه موجود في السطر {line}" },
  NUMBER_TWICE: { en: "The same number is in line {line} already", ar: "الرقم نفسه موجود في السطر {line}" },
  NUMBER_TAKEN: { en: "The number {value} belongs to somebody with another name", ar: "الرقم {value} لشخص باسم آخر" },
  // Names and guardians
  PARTS: { en: "With Arabic name parts, the first and the family name are required", ar: "عند كتابة أجزاء الاسم العربي يلزم الاسم الأول واسم العائلة" },
  GUARDIAN_NO_NAME: { en: "The guardian has a phone but no name", ar: "لولي الأمر هاتف بدون اسم" },
  GUARDIAN_NO_PHONE: { en: "The guardian has a name but no phone", ar: "لولي الأمر اسم بدون هاتف" },
  GUARDIAN_TWICE: { en: "The same guardian is in this row twice", ar: "ولي الأمر نفسه مكرر في هذا الصف" },
  BLOCKED: { en: "A blocked guardian of this child has this phone or this name: the row is refused", ar: "لهذا الطالب ولي أمر محظور بهذا الهاتف أو الاسم: رُفض الصف" },
  CHOICE: { en: "The chosen person is not one of those the screen offered", ar: "الشخص المختار ليس ممن عرضتهم الشاشة" },
  // Remarks: the row is fine, staff should know
  PHONE_ZERO: { en: "The phone lost its first 0 in Excel, so it is saved as {value}", ar: "فقد الهاتف الصفر الأول في إكسل، وسيُحفظ {value}" },
  OTHER_NAME_SAME_PHONE: { en: "Another person has the same phone", ar: "لشخص آخر الهاتف نفسه" },
  WITHOUT_CLASS: { en: "Without a class", ar: "بدون فصل" },
  RELATIONSHIP_EMPTY: { en: "No relationship given, so it is saved as other", ar: "لم تُكتب صلة القرابة، وستُحفظ: أخرى" },
  DIFFERS: { en: "{column} {from} → {to}", ar: "{column}: {from} ← {to}" },
  // Questions
  MAYBE_SAME: { en: "Maybe the same person is in the school already: staff decide", ar: "ربما يكون الشخص نفسه موجوداً في المدرسة: القرار لكم" },
  MAYBE_SAME_LINE: { en: "Maybe the same person as in line {line}: staff decide", ar: "ربما يكون الشخص نفسه في السطر {line}: القرار لكم" },
  GUARDIAN_KNOWN: { en: "Somebody with this guardian's phone is in the school already: staff decide", ar: "يوجد في المدرسة شخص بهاتف ولي الأمر هذا: القرار لكم" },
  // Taking back
  GONE: { en: "Already gone", ar: "حُذف من قبل" },
  CHANGED: { en: "Changed since the import", ar: "تغيّر منذ الاستيراد" },
  LOGIN: { en: "Has a login", ar: "لديه حساب دخول" },
  USED: { en: "Used by: {value}", ar: "مستخدم في: {value}" },
  WITH_OTHER: { en: "Belongs to a record that stays", ar: "يتبع سجلاً سيبقى" },
  INVOICED: { en: "On an invoice already", ar: "موجود في فاتورة" },
} as const

export type NoteCode = keyof typeof TEXTS

export function importText(code: NoteCode, params: NoteParams = {}, locale: string = "en"): string {
  const text: string = TEXTS[code]?.[locale === "ar" ? "ar" : "en"] ?? code
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? ""))
}

/** The column titles, for the faults on the screen. */
const COLUMNS: Record<string, { en: string; ar: string }> = {
  gradeNumber: { en: "Grade number", ar: "رقم الصف" },
  section: { en: "Section", ar: "الشعبة" },
  capacity: { en: "Capacity", ar: "السعة" },
  teacherNo: { en: "Teacher staff number", ar: "رقم معلم الصف" },
  schoolYear: { en: "School year", ar: "العام الدراسي" },
  code: { en: "Code", ar: "الرمز" },
  name: { en: "Name", ar: "الاسم" },
  nameAr: { en: "Name (Arabic)", ar: "الاسم بالعربية" },
  frequency: { en: "How often", ar: "الدورية" },
  amount: { en: "Amount", ar: "المبلغ" },
  employeeNo: { en: "Staff number", ar: "الرقم الوظيفي" },
  studentNo: { en: "Student number", ar: "رقم الطالب" },
  fullName: { en: "Name (English)", ar: "الاسم بالإنجليزية" },
  fullNameAr: { en: "Name (Arabic)", ar: "الاسم بالعربية" },
  firstNameAr: { en: "First name (Arabic)", ar: "الاسم الأول" },
  fatherNameAr: { en: "Father's name (Arabic)", ar: "اسم الأب" },
  grandfatherNameAr: { en: "Grandfather's name (Arabic)", ar: "اسم الجد" },
  familyNameAr: { en: "Family name (Arabic)", ar: "اسم العائلة" },
  gender: { en: "Gender", ar: "الجنس" },
  dateOfBirth: { en: "Date of birth", ar: "تاريخ الميلاد" },
  nationality: { en: "Nationality", ar: "الجنسية" },
  address: { en: "Address", ar: "العنوان" },
  previousSchool: { en: "Previous school", ar: "المدرسة السابقة" },
  className: { en: "Class", ar: "الفصل" },
  position: { en: "Position", ar: "الوظيفة" },
  isTeacher: { en: "Teacher", ar: "معلم" },
  hireDate: { en: "Start date", ar: "تاريخ المباشرة" },
  phone: { en: "Phone", ar: "الهاتف" },
  email: { en: "Email", ar: "البريد" },
  qualification: { en: "Qualification", ar: "المؤهل" },
  specialization: { en: "Subject", ar: "التخصص" },
  department: { en: "Department", ar: "القسم" },
  relationship: { en: "Relationship", ar: "صلة القرابة" },
  guardianName: { en: "Guardian name", ar: "اسم ولي الأمر" },
  guardianAr: { en: "Guardian name (Arabic)", ar: "اسم ولي الأمر بالعربية" },
  guardian1Name: { en: "Guardian 1 name", ar: "اسم ولي الأمر 1" },
  guardian1Ar: { en: "Guardian 1 name (Arabic)", ar: "اسم ولي الأمر 1 بالعربية" },
  guardian1Rel: { en: "Guardian 1 relationship", ar: "صلة ولي الأمر 1" },
  guardian1Phone: { en: "Guardian 1 phone", ar: "هاتف ولي الأمر 1" },
  guardian1Email: { en: "Guardian 1 email", ar: "بريد ولي الأمر 1" },
  guardian2Name: { en: "Guardian 2 name", ar: "اسم ولي الأمر 2" },
  guardian2Ar: { en: "Guardian 2 name (Arabic)", ar: "اسم ولي الأمر 2 بالعربية" },
  guardian2Rel: { en: "Guardian 2 relationship", ar: "صلة ولي الأمر 2" },
  guardian2Phone: { en: "Guardian 2 phone", ar: "هاتف ولي الأمر 2" },
  guardian2Email: { en: "Guardian 2 email", ar: "بريد ولي الأمر 2" },
}

export function columnText(key: string, locale: string): string {
  return COLUMNS[key]?.[locale === "ar" ? "ar" : "en"] ?? key
}

/** What a record is called in the take-back list. Anything not named here
 *  reads as "another record", never as a table name. */
const MODELS: Record<string, { en: string; ar: string }> = {
  Student: { en: "Student", ar: "طالب" },
  Guardian: { en: "Guardian", ar: "ولي أمر" },
  StudentGuardian: { en: "Link of a child and a guardian", ar: "ربط طالب بولي أمر" },
  Enrollment: { en: "Place in a class", ar: "مقعد في فصل" },
  Employee: { en: "Staff member", ar: "موظف" },
  ClassRoom: { en: "Class", ar: "فصل" },
  FeeType: { en: "Fee", ar: "رسم" },
  FeeStructure: { en: "Amount for a grade", ar: "مبلغ لصف" },
  AttendanceRecord: { en: "attendance", ar: "الحضور" },
  Invoice: { en: "an invoice", ar: "فاتورة" },
  InvoiceItem: { en: "an invoice", ar: "فاتورة" },
  StudentDocument: { en: "a document", ar: "مستند" },
  Invitation: { en: "an invitation", ar: "دعوة" },
  ClassSubject: { en: "a subject", ar: "مادة" },
  TimetableSlot: { en: "the timetable", ar: "الجدول" },
  GradeRecord: { en: "a mark", ar: "درجة" },
  ExamResult: { en: "an exam", ar: "امتحان" },
}

export function modelText(model: string, locale: string): string {
  const ar = locale === "ar"
  return MODELS[model]?.[ar ? "ar" : "en"] ?? (ar ? "سجل آخر" : "another record")
}
