import { useSyncExternalStore } from 'react';

export type Language = 'en' | 'ar';
const KEY = 'trivia:language';
const read = (): Language => {
  try { return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
};
let current: Language = read();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); }
export function useLanguage() { return useSyncExternalStore(subscribe, () => current, () => 'en'); }
export function setLanguage(language: Language) {
  current = language;
  try { localStorage.setItem(KEY, language); } catch { /* storage may be unavailable */ }
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  listeners.forEach((listener) => listener());
}
export function LanguageButton() {
  const language = useLanguage();
  return <button type="button" className="language-switch" aria-label={language === 'en' ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'}
    onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}>
    {language === 'en' ? 'العربية' : 'English'}
  </button>;
}

/** Core shared interface copy; keep question content in its own catalogue. */
const ar: Record<string, string> = {
  'Game setup': 'إعداد اللعبة', 'Trivia': 'معلومات عامة', 'Night': 'ليلة', 'Music, history, Disney, Marvel and more. Everyone plays on their own phone.': 'الموسيقى والتاريخ وديزني ومارفل وغيرها. يلعب الجميع عبر هواتفهم.', 'Host a game': 'أنشئ لعبة', 'Join with a code': 'انضم باستخدام رمز', Questions: 'الأسئلة', 'Seconds to answer': 'ثوانٍ للإجابة',
  'Between questions': 'بين الأسئلة', 'I press next': 'أضغط للمتابعة', 'Keep moving': 'المتابعة تلقائيًا',
  Topics: 'الفئات', Players: 'اللاعبون', Remove: 'إزالة', Done: 'تم',
  Music: 'الموسيقى', History: 'التاريخ', Disney: 'ديزني', Marvel: 'مارفل', 'Film & TV': 'الأفلام والتلفزيون',
  'Egyptian culture': 'الثقافة المصرية', 'Science & nature': 'العلوم والطبيعة', 'Around the world': 'حول العالم', 'Food & drink': 'الطعام والشراب',
  'Everyone’s in': 'الجميع جاهز', 'Time’s up': 'انتهى الوقت', 'Last question': 'السؤال الأخير',
  'Waiting for': 'بانتظار', 'Moving on in a moment': 'سننتقل بعد لحظات',
  'Lost the connection. Trying again…': 'انقطع الاتصال. جارٍ إعادة المحاولة…',
  'And the winner is': 'والفائز هو', 'There’s no game with the code': 'لا توجد لعبة بهذا الرمز',
  'The host took you out of that game.': 'أخرجك المضيف من اللعبة.', 'That game has ended.': 'انتهت هذه اللعبة.',
  'Join the game': 'انضم إلى اللعبة', 'Open the game': 'افتح اللعبة', 'Watch the game': 'شاهد اللعبة',
  'Create a game': 'أنشئ لعبة', 'Join a game': 'انضم إلى لعبة', 'Enter your name': 'أدخل اسمك',
  'Choose a character': 'اختر شخصية', 'Back': 'رجوع', 'Leave': 'مغادرة', 'Next': 'التالي',
  'Question': 'السؤال', 'Correct answer': 'الإجابة الصحيحة', 'The answer is': 'الإجابة هي',
  'Nobody got it': 'لم يُجب أحد إجابة صحيحة', 'Everyone got it': 'أجاب الجميع إجابة صحيحة',
  'Waiting for players': 'بانتظار اللاعبين', 'Copy invite link': 'نسخ رابط الدعوة', 'Copied!': 'تم النسخ!',
};
export function t(text: string, language = current): string {
  if (language === 'en') return text;
  return ar[text] ?? text;
}
