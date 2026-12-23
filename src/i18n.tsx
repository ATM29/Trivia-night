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
export const getLanguage = () => current;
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

const ar: Record<string, string> = {
  'Game setup': 'إعداد اللعبة', Trivia: 'معلومات عامة', Night: 'ليلة',
  'Music, history, Disney, Marvel and more. Everyone plays on their own phone.': 'الموسيقى والتاريخ وديزني ومارفل وغيرها. يلعب الجميع عبر هواتفهم.',
  'Host a game': 'أنشئ لعبة', 'Join with a code': 'انضم باستخدام رمز', Questions: 'الأسئلة', 'Seconds to answer': 'ثوانٍ للإجابة',
  'Between questions': 'بين الأسئلة', 'I press next': 'أضغط للمتابعة', 'Keep moving': 'المتابعة تلقائيًا', Topics: 'الفئات', Players: 'اللاعبون', Remove: 'إزالة', Done: 'تم', questions: 'أسئلة', 'seconds each': 'ثوانٍ لكل سؤال', categories: 'الفئات',
  Music: 'الموسيقى', History: 'التاريخ', Disney: 'ديزني', Marvel: 'مارفل', 'Film & TV': 'الأفلام والتلفزيون',
  'Egyptian culture': 'الثقافة المصرية', 'Science & nature': 'العلوم والطبيعة', 'Around the world': 'حول العالم', 'Food & drink': 'الطعام والشراب',
  'Everyone’s in': 'الجميع جاهز', 'Time’s up': 'انتهى الوقت', 'Last question': 'السؤال الأخير', 'Waiting for': 'بانتظار', 'Moving on in a moment': 'سننتقل بعد لحظات',
  'Lost the connection. Trying again…': 'انقطع الاتصال. جارٍ إعادة المحاولة…', 'And the winner is': 'والفائز هو',
  'Join the game': 'انضم إلى اللعبة', 'Open the game': 'افتح اللعبة', 'Watch the game': 'شاهد اللعبة', 'Create a game': 'أنشئ لعبة', 'Join a game': 'انضم إلى لعبة',
  'Enter your name': 'أدخل اسمك', 'Choose a character': 'اختر شخصية', Back: 'رجوع', Leave: 'مغادرة', Next: 'التالي', Question: 'السؤال',
  'Correct answer': 'الإجابة الصحيحة', 'The answer is': 'الإجابة هي', 'Nobody got it': 'لم يُجب أحد إجابة صحيحة', 'Everyone got it': 'أجاب الجميع إجابة صحيحة',
  'Copy invite link': 'نسخ رابط الدعوة', 'Copied!': 'تم النسخ!',
  'What’s the code?': 'ما الرمز؟', 'Game code': 'رمز اللعبة', 'It’s on the host’s screen.': 'تجد الرمز على شاشة المضيف.',
  'Couldn’t connect. Check your internet and try again.': 'تعذّر الاتصال. تحقّق من الإنترنت وحاول مجددًا.', 'This game is full.': 'هذه اللعبة ممتلئة.',
  'This game has ended.': 'انتهت هذه اللعبة.', 'That didn’t work. Try again.': 'لم تنجح العملية. حاول مجددًا.', 'Joining the game': 'جارٍ الانضمام إلى اللعبة',
  'Hosting a game': 'استضافة لعبة', 'Your name': 'اسمك', 'Your creature': 'شخصيتك', 'Start the game': 'ابدأ اللعبة',
  'Not playing? Use this as the big screen': 'لا تلعب؟ استخدم هذا الجهاز كشاشة عرض',
  'Nobody’s here yet': 'لا يوجد لاعبون بعد', 'Just you so far': 'أنت هنا وحدك حتى الآن', 'in the water': 'في اللعبة',
  'Scan, or join at': 'امسح الرمز أو انضم عبر', 'Waiting for players': 'بانتظار اللاعبين', 'Share the link': 'مشاركة الرابط', 'Link copied': 'تم نسخ الرابط',
  'Answer on your phone': 'أجب من هاتفك', 'Locked in': 'تم تثبيت إجابتك',
  'Out of time': 'انتهى الوقت', 'Not this time': 'ليست الإجابة هذه المرة',
  'Fastest of all': 'الأسرع على الإطلاق', 'You got it': 'إجابة صحيحة!', 'Show the scores': 'اعرض النتائج', 'See who won': 'اعرف الفائز',
  'Next question': 'السؤال التالي', 'You': 'أنت', 'Nobody’s scored yet': 'لم يحرز أحد نقاطًا بعد', 'Who picked what': 'من اختار ماذا؟',
  'Play again': 'العب مجددًا', 'Nobody scored': 'لم يحرز أحد نقاطًا', 'Nobody picked this one': 'لم يختر أحد هذه الإجابة', 'Come and play': 'تعال والعب', 'QR code to join this game': 'رمز QR للانضمام إلى اللعبة',
  'Three, two, one, go!': 'ثلاثة، اثنان، واحد، انطلق!', 'the host': 'المضيف',
  of: 'من', points: 'نقطة',
  'You came': 'حصلت على المركز', 'with': 'برصيد', 'Locked in. Waiting for': 'تم تسجيل إجابتك. بانتظار',
  'Check it and try again.': 'تحقق من الرمز وحاول مجددًا.',
  'You’re': 'أنت في المركز', 'behind': 'متأخرًا عن',
  };
export function t(text: string, language = current): string {
  if (language === 'en') return text;
  const noGame = text.match(/^There’s no game with the code (.+)\.(.*)$/);
  if (noGame) return `لا توجد لعبة بالرمز ${noGame[1]}.${noGame[2] ? ' تحقق منه وحاول مجددًا.' : ''}`;
  const answered = text.match(/^([0-9٠-٩]+) of ([0-9٠-٩]+) have answered$/);
  if (answered) return `أجاب ${answered[1]} من أصل ${answered[2]}`;
  const inGame = text.match(/^([0-9٠-٩]+) of ([0-9٠-٩]+) in$/);
  if (inGame) return `${inGame[1]} من ${inGame[2]} في اللعبة`;
  const ordinal = text.match(/^(\d+)(st|nd|rd|th)$/);
  if (ordinal) return `المركز ${ordinal[1]}`;
  return ar[text] ?? text;
}
