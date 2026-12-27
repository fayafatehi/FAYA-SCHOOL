/**
 * Screen tests for the exam take screen (N1). They DRAW the real screen
 * (app/exams/[id]/take.tsx) with react-test-renderer against a stand-in
 * server that keeps the answers per student — the faults the review found by
 * drawing screens are exactly the ones helper-file tests cannot see.
 *
 * Numbering follows the repair prompt's list of eight screen tests; the last
 * three cover the 404 contract (N1d) and the attemptId-less payload (N1b).
 *
 * Every fault-driven test fails on 6771398:
 *  1/2  the phone copy was written one change behind and always won (N1a)
 *  3    leaving the screen dropped the waiting save (dispose) (N1a)
 *  4    a reopen neither showed nor resent the unconfirmed change (N1a/c)
 *  5/6  copies were keyed without the student and survived sign-out (N1b)
 *  7    nothing retried itself when the connection returned (N1c)
 *  9    the first-try 404 was read as handed in (N1d)
 */
import { act } from 'react-test-renderer';
import { fakeServer } from './helpers/exam-fake-server';
import { __store as asyncStorageMap } from './helpers/async-storage-stub';
import { __reset as resetSecureStore } from './helpers/secure-store-stub';
import { __redirects, __reset as resetRouter } from './helpers/expo-router-stub';
import { Alert, AppState } from './helpers/react-native-stub';
import {
  findAllText,
  optionIsSelected,
  pressNext,
  pressPrevious,
  pressSubmit,
  chooseOption,
  renderAuthOnly,
  renderExamScreen,
  settle,
  signIn,
  signOut,
  typeAnswer,
  unmountAll,
} from './helpers/render-exam-screen';
import { en } from '@/i18n/en';

jest.mock('react-native', () => require('./helpers/react-native-stub'));
jest.mock('@expo/vector-icons', () => require('./helpers/feather-stub'));
jest.mock('expo-router', () => require('./helpers/expo-router-stub'));
jest.mock('@react-native-async-storage/async-storage', () => require('./helpers/async-storage-stub'));
jest.mock('expo-secure-store', () => require('./helpers/secure-store-stub'));
jest.mock('react-native-safe-area-context', () => require('./helpers/safe-area-stub'));

const STUDENT_ONE = 'student-one@example.com';
const STUDENT_TWO = 'student-two@example.com';
const DRAFT_PREFIX = 'faya.exam.draft.';
const OWNER_KEY = 'faya.exam.draft.2.owner';

// React 19: act() requires the test environment to opt in.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Storage keys currently holding exam copies on the phone (owner marker aside). */
function examCopyKeys(): string[] {
  return Array.from(asyncStorageMap.keys()).filter(
    (key) => key.startsWith(DRAFT_PREFIX) && key !== OWNER_KEY,
  );
}

function phoneCopy(): Record<string, string> {
  const raw = asyncStorageMap.get('faya.exam.draft.2.attempt-1');
  if (!raw) return {};
  try {
    return (JSON.parse(raw) as { answers?: Record<string, string> }).answers ?? {};
  } catch {
    return {};
  }
}

/** Opens the exam screen for a student: providers first (sign-in), then the screen. */
async function openExamAs(email: string) {
  await renderAuthOnly();
  await signIn(email);
  await unmountAll();
  return renderExamScreen();
}

beforeEach(() => {
  jest.useFakeTimers();
  fakeServer.reset();
  fakeServer.install();
  asyncStorageMap.clear();
  resetSecureStore();
  resetRouter();
  Alert.calls.length = 0;
  Alert.__last = null;
});

afterEach(async () => {
  await unmountAll();
  jest.useRealTimers();
});

describe('exam take screen (drawn)', () => {
  it('screen test 1 — the newest MCQ answer comes back after leave+come back and is handed in (N1a)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);

    await chooseOption(renderer, 'A');
    await pressNext(renderer); // flush → the server saves A
    expect(fakeServer.patchLog(STUDENT_ONE).at(-1)?.q1).toBe('A');

    await pressPrevious(renderer);
    await chooseOption(renderer, 'B');
    await pressNext(renderer); // flush → the server saves B
    expect(fakeServer.patchLog(STUDENT_ONE).at(-1)?.q1).toBe('B');

    // Leave the screen and come back.
    await unmountAll();
    const reopened = await renderExamScreen();
    await settle();

    expect(optionIsSelected(reopened, 'B')).toBe(true);

    fakeServer.queueSubmit(STUDENT_ONE, 'ok');
    await pressSubmit(reopened);
    await settle();
    expect(fakeServer.submitLog(STUDENT_ONE).at(-1)?.q1).toBe('B');
  });

  it('screen test 1b — the same with a typed text (N1a)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);

    await chooseOption(renderer, 'A');
    await pressNext(renderer); // q1 saved
    await typeAnswer(renderer, 'first typed');
    await pressNext(renderer); // q2 saved
    await typeAnswer(renderer, 'final typed');
    await pressNext(renderer); // q2 saved again

    await unmountAll();
    const reopened = await renderExamScreen();
    await settle();
    await pressNext(reopened); // to the essay question
    const input = reopened.root.find((node) => (node.type as unknown as string) === 'TextInput');
    expect(input.props.value).toBe('final typed');

    fakeServer.queueSubmit(STUDENT_ONE, 'ok');
    await pressSubmit(reopened);
    await settle();
    expect(fakeServer.submitLog(STUDENT_ONE).at(-1)?.q2).toBe('final typed');
  });

  it('screen test 2 — an answer changed on the server wins over the phone copy (N1a)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);

    await chooseOption(renderer, 'A');
    await pressNext(renderer); // saved and confirmed → the copy drops it
    await unmountAll();

    // As the website would: the same student changed the answer there.
    fakeServer.changeAnswersOnServer(STUDENT_ONE, { q1: 'C' });

    const reopened = await renderExamScreen();
    await settle();
    expect(optionIsSelected(reopened, 'C')).toBe(true);
    expect(optionIsSelected(reopened, 'A')).toBe(false);
  });

  it('screen test 3 — change an answer and leave at once: it is on the server or in the copy (N1a)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);

    await chooseOption(renderer, 'D');
    // Leave at once — no navigation, no background event, plain unmount.
    await unmountAll();
    await settle();

    const onServer = fakeServer.serverAnswers(STUDENT_ONE).q1 === 'D';
    const onPhone = phoneCopy().q1 === 'D';
    expect(onServer || onPhone).toBe(true);
    // And the answer is nowhere lost: the flush carried it to the server.
    expect(onServer).toBe(true);
  });

  it('screen test 4 — offline edit, close without events, come back with connection: shown and sent (N1a/N1c)', async () => {
    fakeServer.setPatchOffline(STUDENT_ONE, true);
    const renderer = await openExamAs(STUDENT_ONE);

    await chooseOption(renderer, 'D');
    await unmountAll(); // close without any event
    await settle();

    fakeServer.setPatchOffline(STUDENT_ONE, false);
    const reopened = await renderExamScreen();
    await settle();

    // The change is there …
    expect(optionIsSelected(reopened, 'D')).toBe(true);
    // … and is sent to the server by itself.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    await settle();
    expect(fakeServer.patchLog(STUDENT_ONE).some((patch) => patch.q1 === 'D')).toBe(true);
  });

  it('screen test 5 — two students, one phone: sign-out wipes the first student’s answers (N1b)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    await chooseOption(renderer, 'A');
    await pressNext(renderer); // saved
    await unmountAll(); // student one leaves the exam screen

    // Signs out from Settings (another screen — nothing exam-related is open).
    await renderAuthOnly();
    await signOut();
    await unmountAll();

    expect(examCopyKeys()).toEqual([]);

    // Student two signs in on the same phone and opens the same exam.
    await renderAuthOnly();
    await signIn(STUDENT_TWO);
    await unmountAll();
    const second = await renderExamScreen();
    await settle();

    expect(optionIsSelected(second, 'A')).toBe(false);
    expect(optionIsSelected(second, 'B')).toBe(false);

    // … and hands in only their own (empty) answers.
    fakeServer.queueSubmit(STUDENT_TWO, 'ok');
    await pressSubmit(second);
    await settle();
    expect(fakeServer.submitLog(STUDENT_TWO).at(-1)).toEqual({});
    expect(fakeServer.submitLog(STUDENT_ONE)).toEqual([]);
    expect(examCopyKeys()).toEqual([]);
  });

  it('screen test 6 — the session ends mid-exam: the same student goes on, another gets nothing (N1b)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    await chooseOption(renderer, 'B'); // copy holds the answer, save pending

    // The session ends on the server while the exam is open.
    fakeServer.expireSession(STUDENT_ONE);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000); // the debounced save hits the 401
    });
    await settle();

    expect(__redirects()).toContain('/login');

    // Only the session ended — the copy stays on the phone.
    expect(examCopyKeys()).toContain('faya.exam.draft.2.attempt-1');
    expect(asyncStorageMap.get(OWNER_KEY)).toBe('user-1');
    expect(phoneCopy().q1).toBe('B');

    // The SAME student signs in again and goes on.
    await unmountAll();
    await renderAuthOnly();
    await signIn(STUDENT_ONE);
    await unmountAll();
    const reopened = await renderExamScreen();
    await settle();
    expect(optionIsSelected(reopened, 'B')).toBe(true);

    // ANOTHER student instead: nothing of student one survives.
    await unmountAll();
    await renderAuthOnly();
    await signIn(STUDENT_TWO);
    await unmountAll();
    expect(examCopyKeys()).toEqual([]);
    const forOther = await renderExamScreen();
    await settle();
    expect(optionIsSelected(forOther, 'B')).toBe(false);
  });

  it('screen test 7 — connection fails and returns: save and hand-in arrive with no press (N1c)', async () => {
    fakeServer.setPatchOffline(STUDENT_ONE, true);
    fakeServer.queueSubmit(STUDENT_ONE, 'network');
    fakeServer.queueSubmit(STUDENT_ONE, 'ok');

    const renderer = await openExamAs(STUDENT_ONE);
    await chooseOption(renderer, 'A');
    await settle();

    // The save failed while offline …
    expect(fakeServer.patchLog(STUDENT_ONE)).toEqual([]);

    // … and the hand-in fails too, but the screen says it is still trying.
    await pressSubmit(renderer);
    await settle();
    expect(fakeServer.submitLog(STUDENT_ONE)).toEqual([]);
    expect(
      findAllText(renderer, en['examTake.submitRetry']).length,
    ).toBeGreaterThan(0);

    // The connection comes back (the app comes to the front).
    fakeServer.setPatchOffline(STUDENT_ONE, false);
    await act(async () => {
      AppState.__fire('active');
      await Promise.resolve();
    });
    await settle();

    expect(fakeServer.patchLog(STUDENT_ONE).some((patch) => patch.q1 === 'A')).toBe(true);
    expect(fakeServer.submitLog(STUDENT_ONE).at(-1)?.q1).toBe('A');
    expect(
      findAllText(renderer, en['examTake.successSubmittedTitle']).length,
    ).toBeGreaterThan(0);
  });

  it('screen test 8 — one answer, then 30 seconds with no change: exactly one save (N1c guard)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    await chooseOption(renderer, 'A');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    await settle();
    expect(fakeServer.patchLog(STUDENT_ONE).length).toBe(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    await settle();
    expect(fakeServer.patchLog(STUDENT_ONE).length).toBe(1);
  });

  it('screen test 9 — a first-try 404 asks GET attempt and says what is true (N1d)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    fakeServer.queueSubmit(STUDENT_ONE, '404'); // the attempt is still active

    await chooseOption(renderer, 'A');
    await pressSubmit(renderer);
    await settle();

    // NOT claimed as handed in: the hand-in was not sent again, the screen
    // says the exam is not handed in yet, and the server was asked (GET attempt).
    expect(fakeServer.submitLog(STUDENT_ONE)).toEqual([]);
    expect(fakeServer.getCalls('GET', '/attempt').length).toBeGreaterThan(0);
    expect(
      findAllText(renderer, en['examTake.submitRetry']).length,
    ).toBeGreaterThan(0);
    expect(
      findAllText(renderer, en['examTake.successSubmittedTitle']).length,
    ).toBe(0);

    // And it tries again by itself until the hand-in arrives.
    fakeServer.queueSubmit(STUDENT_ONE, 'ok');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_000);
    });
    await settle();
    expect(fakeServer.submitLog(STUDENT_ONE).length).toBe(1);
    expect(
      findAllText(renderer, en['examTake.successSubmittedTitle']).length,
    ).toBeGreaterThan(0);
  });

  it('screen test 10 — a first-try 404 after the attempt finished elsewhere reads as handed in (N1d)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    fakeServer.completeAttempt(STUDENT_ONE); // GET attempt answers active:false
    fakeServer.queueSubmit(STUDENT_ONE, '404');

    await chooseOption(renderer, 'A');
    await pressSubmit(renderer);
    await settle();

    expect(
      findAllText(renderer, en['examTake.successSubmittedTitle']).length,
    ).toBeGreaterThan(0);
  });

  it('screen test 11 — a 404 after an earlier failed try counts as handed in (N1d)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    fakeServer.queueSubmit(STUDENT_ONE, 'network'); // earlier try, answer may have arrived
    fakeServer.queueSubmit(STUDENT_ONE, '404');

    await chooseOption(renderer, 'A');
    await pressSubmit(renderer);
    await settle();
    // The first try failed on the connection; the screen says it keeps trying.
    expect(
      findAllText(renderer, en['examTake.submitRetry']).length,
    ).toBeGreaterThan(0);

    // The retry by itself hits the 404 — with an earlier try this IS handed in.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_000);
    });
    await settle();

    expect(
      findAllText(renderer, en['examTake.successSubmittedTitle']).length,
    ).toBeGreaterThan(0);
    expect(fakeServer.getCalls('GET', '/attempt').length).toBe(0);
  });

  it('screen test 12 — without a server attemptId no copy is kept on the phone (N1b)', async () => {
    fakeServer.hideAttemptId(STUDENT_ONE);
    const renderer = await openExamAs(STUDENT_ONE);
    await settle();

    await chooseOption(renderer, 'A');
    await pressNext(renderer);
    expect(fakeServer.patchLog(STUDENT_ONE).at(-1)?.q1).toBe('A');

    await unmountAll();
    await settle();
    expect(examCopyKeys()).toEqual([]);
  });

  it.each([
    ['the hand-in', 'submit'],
    ['the last save before it', 'patch'],
  ])('screen test 13 — %s is slow, the student leaves and signs out: nothing goes out as the next student (P1)', async (_name, slow) => {
    jest.useFakeTimers();
    try {
      const first = await openExamAs(STUDENT_ONE);
      await chooseOption(first, 'A');
      if (slow === 'patch') fakeServer.holdPatches(STUDENT_ONE);
      else fakeServer.queueSubmit(STUDENT_ONE, 'held');
      await pressSubmit(first);
      await settle();

      await unmountAll(); // Back
      await renderAuthOnly();
      await signOut();
      await signIn(STUDENT_TWO);
      await unmountAll();
      const second = await renderExamScreen();
      await settle();
      expect(fakeServer.attemptActive(STUDENT_TWO)).toBe(true);

      await act(async () => {
        fakeServer.failHeldRequests();
        await Promise.resolve();
      });
      await settle();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(20_000);
      });

      expect(fakeServer.submitLog(STUDENT_TWO)).toEqual([]);
      expect(fakeServer.serverAnswers(STUDENT_TWO)).toEqual({});
      expect(fakeServer.attemptActive(STUDENT_TWO)).toBe(true);
      expect(optionIsSelected(second, 'A')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('screen test 14 — an answer given on the website stays when another one is changed on the phone (P1)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    fakeServer.changeAnswersOnServer(STUDENT_ONE, { q2: 'from the website' });

    await chooseOption(renderer, 'A');
    await pressNext(renderer);
    expect(fakeServer.serverAnswers(STUDENT_ONE)).toEqual({ q1: 'A', q2: 'from the website' });

    await pressSubmit(renderer);
    await settle();
    expect(fakeServer.submitLog(STUDENT_ONE).at(-1)).toEqual({ q1: 'A' });
  });

  it('screen test 15 — a text with a space at the end is saved, so a later change on the website wins (P1)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    await pressNext(renderer);
    await typeAnswer(renderer, 'Aden is ');
    await pressPrevious(renderer);
    await settle();
    expect(phoneCopy()).toEqual({});

    fakeServer.changeAnswersOnServer(STUDENT_ONE, { q2: 'Sanaa' });
    await unmountAll();
    const reopened = await renderExamScreen();
    await settle();
    await pressNext(reopened);
    expect(
      reopened.root.find((node) => (node.type as unknown) === 'TextInput').props.value,
    ).toBe('Sanaa');
  });

  it('screen test 16 — a save arrives but its answer is lost, the student changes back: the change back is saved (P1)', async () => {
    const renderer = await openExamAs(STUDENT_ONE);
    await chooseOption(renderer, 'A');
    await pressNext(renderer);
    await pressPrevious(renderer);
    fakeServer.losePatchAnswers(STUDENT_ONE, true);
    await chooseOption(renderer, 'B');
    await pressNext(renderer);
    await settle();
    expect(fakeServer.serverAnswers(STUDENT_ONE).q1).toBe('B');

    await pressPrevious(renderer);
    fakeServer.losePatchAnswers(STUDENT_ONE, false);
    await chooseOption(renderer, 'A');
    expect(phoneCopy()).toEqual({ q1: 'A' });
    await pressNext(renderer);
    await settle();
    expect(fakeServer.serverAnswers(STUDENT_ONE).q1).toBe('A');
  });
});
