// Proof that a practice quiz was given to a student. Building a quiz returns a
// signed list of its question ids, and checking answers requires it back, so
// only questions the student was actually given can be graded. Same signing
// scheme as the session and passkey tokens, so nothing extra is stored.
import { SignJWT, jwtVerify } from "jose"
import { authSecretKey } from "@/lib/auth/secret"

export const PRACTICE_QUIZ_HOURS = 24

export async function signPracticeQuiz(studentId: string, questionIds: string[]): Promise<string> {
  return new SignJWT({ typ: "practice-quiz", questionIds })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(studentId)
    .setIssuedAt()
    .setExpirationTime(`${PRACTICE_QUIZ_HOURS}h`)
    .sign(authSecretKey())
}

/** Question ids of a quiz given to this student, or null for anything else. */
export async function verifyPracticeQuiz(token: string, studentId: string): Promise<string[] | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretKey(), { subject: studentId })
    if (payload.typ !== "practice-quiz" || !Array.isArray(payload.questionIds)) return null
    return payload.questionIds.map(String)
  } catch {
    return null
  }
}
