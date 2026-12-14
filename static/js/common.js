/* Lamma - shared by the login page and the app:
   the three languages, light/dark theme, and small helpers for building the page. */
'use strict';

// ---------- Languages ----------

const TEXT = {
  en: {
    name: 'English', dir: 'ltr', locale: 'en-US', langLabel: 'Language',
    // login
    tagline: 'The family, together, wherever you are.', user: 'Username', pass: 'Password',
    show: 'Show password', hide: 'Hide password', login: 'Log in', loggingIn: 'Logging in…',
    noAccount: 'No account yet? Ask Mazen to add you.',
    mapLabel: 'A turning globe with a message travelling between Gießen and Amman',
    wrongLogin: 'Wrong username or password.', tooMany: 'Too many wrong tries. Wait 15 minutes.',
    cantReach: "Can't reach Lamma. Check your internet.", waking: 'Waking Lamma up. This can take up to a minute.',
    // chat list
    chats: 'Chats', settings: 'Settings', search: 'Search', searchLabel: 'Search chats',
    newChat: 'New chat', newGroup: 'New group', groups: 'Groups', privateChats: 'Private chats', people: 'People',
    inCity: '{time} in {city}', online: 'Online', onlineCount: '{n} of {m} online',
    typing: 'typing…', nameTyping: '{name} is typing…', youColon: 'You: {text}', nameColon: '{name}: {text}',
    unread: '{n} unread', noChats: 'No chats yet. Start one with New chat.', noMatches: 'No chats match your search.',
    noPeople: 'No one else is here yet.', chooseChat: 'Choose a chat to start talking.',
    // chat
    seen: 'Seen', seenBy: 'Seen by {n}', seenAll: 'Seen by everyone', today: 'Today', yesterday: 'Yesterday',
    message: 'Message', send: 'Send', back: 'Back', backToChats: 'Back to chats', jumpDown: 'Jump to new messages',
    sendFailed: "Not sent, you're offline. Your message is still in the box.",
    // groups
    groupInfo: 'Group info', groupName: 'Group name', choosePeople: 'Choose people', createGroup: 'Create group',
    members: 'Members ({n})', memberYou: '{name} (you)', addPeople: 'Add people', add: 'Add',
    noOneToAdd: 'Everyone is already in this group.', leaveGroup: 'Leave group', tapAgain: 'Tap again to leave',
    groupNeedsName: 'Give the group a name.', groupNeedsPeople: 'Choose at least one person.',
    // settings
    language: 'Language', appearance: 'Appearance', light: 'Light', dark: 'Dark', auto: 'Like my phone',
    usernameLabel: 'Username: {u}', yourCity: 'Your city',
    cityHint: 'Shown next to your time, so the family knows what time it is for you.',
    save: 'Save', saved: 'Saved', changePassword: 'Change password', currentPassword: 'Current password',
    newPassword: 'New password', repeatPassword: 'New password again',
    passwordChanged: 'Password changed. Your other devices were logged out.',
    wrongCurrent: "Your current password isn't right.", tooShort: 'Use at least 8 characters.',
    mismatch: "The new passwords don't match.", logout: 'Log out',
    // connection
    connecting: 'Connecting…', offline: 'No connection. Trying again…', somethingWrong: 'Something went wrong. Try again.',
    // photos and voice notes
    photo: 'Photo', voiceMessage: 'Voice message', voiceWithTime: 'Voice message ({d})',
    photoGone: 'Photo expired', voiceGone: 'Voice message expired',
    goneIn: 'Gone in {time}', timeLeft: '{time} left',
    hours: { one: '{n} h', other: '{n} h' }, minutes: { one: '{n} min', other: '{n} min' },
    sendPhoto: 'Send a photo', recordVoice: 'Record a voice message', recording: 'Recording',
    stopRecording: 'Stop recording', deleteRecording: 'Delete recording', listen: 'Listen', pause: 'Pause',
    playVoice: 'Play voice message from {name}, {d}', sending: 'Sending…', cancel: 'Cancel', close: 'Close',
    savePhoto: 'Save photo', saveVoice: 'Save voice message', photoFrom: 'Photo from {name}', sendThisPhoto: 'Send this photo?',
    mediaHint: 'Photos and voice messages disappear after 24 hours. Tap Save to keep one.',
    micDenied: "Lamma can't use your microphone. Allow it in your browser settings and try again.",
    micUnsupported: "This browser can't record voice messages.",
    photoUnsupported: "This photo can't be opened. Try another one.",
    tooBig: "That's too big to send.", storageFull: 'Lamma is full right now. Try again tomorrow.',
    uploadFailed: "Couldn't send. Check your internet and try again.",
    playFailed: "This voice message can't play here.", alreadyGone: 'This disappeared after 24 hours.',
    voiceLimit: 'Voice messages can be up to 5 minutes long.',
  },
  ar: {
    name: 'العربية', dir: 'rtl', locale: 'ar-JO', langLabel: 'اللغة',
    tagline: 'العيلة مع بعض، وين ما كنتوا.', user: 'اسم المستخدم', pass: 'كلمة السر',
    show: 'إظهار كلمة السر', hide: 'إخفاء كلمة السر', login: 'تسجيل الدخول', loggingIn: 'جارٍ تسجيل الدخول…',
    noAccount: 'ما عندك حساب؟ اطلب من مازن يضيفك.',
    mapLabel: 'كرة أرضية تدور ورسالة تنتقل بين غيسن وعمّان',
    wrongLogin: 'اسم المستخدم أو كلمة السر غلط.', tooMany: 'محاولات غلط كثيرة. استنّى ١٥ دقيقة.',
    cantReach: 'ما قدرنا نوصل للمّة. تأكد من الإنترنت.', waking: 'لمّة عم تصحى. ممكن تاخذ لحد دقيقة.',
    chats: 'المحادثات', settings: 'الإعدادات', search: 'بحث', searchLabel: 'ابحث في المحادثات',
    newChat: 'محادثة جديدة', newGroup: 'مجموعة جديدة', groups: 'المجموعات', privateChats: 'المحادثات الخاصة', people: 'الناس',
    inCity: '{time} في {city}', online: 'أونلاين', onlineCount: '{n} متصلين من {m}',
    typing: 'يكتب…', nameTyping: '{name} يكتب…', youColon: 'أنت: {text}', nameColon: '{name}: {text}',
    unread: '{n} غير مقروءة', noChats: 'ما في محادثات لسّا. ابدأ وحدة من «محادثة جديدة».', noMatches: 'ما في محادثات بهالاسم.',
    noPeople: 'ما في حدا ثاني هون لسّا.', chooseChat: 'اختر محادثة وابدأ الحكي.',
    seen: 'تمت المشاهدة', seenBy: 'شافها {n}', seenAll: 'شافها الكل', today: 'اليوم', yesterday: 'أمس',
    message: 'اكتب رسالة', send: 'إرسال', back: 'رجوع', backToChats: 'رجوع إلى المحادثات', jumpDown: 'انزل للرسائل الجديدة',
    sendFailed: 'ما انبعتت لأنك مش متصل. الرسالة لسّا بالمربع.',
    groupInfo: 'معلومات المجموعة', groupName: 'اسم المجموعة', choosePeople: 'اختر الناس', createGroup: 'أنشئ المجموعة',
    members: 'الأعضاء ({n})', memberYou: '{name} (أنت)', addPeople: 'إضافة ناس', add: 'إضافة',
    noOneToAdd: 'كل الناس موجودين بالمجموعة.', leaveGroup: 'مغادرة المجموعة', tapAgain: 'اضغط مرة ثانية للمغادرة',
    groupNeedsName: 'اكتب اسم للمجموعة.', groupNeedsPeople: 'اختر شخص واحد على الأقل.',
    language: 'اللغة', appearance: 'المظهر', light: 'فاتح', dark: 'داكن', auto: 'مثل جوّالي',
    usernameLabel: 'اسم المستخدم: {u}', yourCity: 'مدينتك',
    cityHint: 'بتظهر جنب ساعتك، عشان العيلة تعرف قديش الساعة عندك.',
    save: 'حفظ', saved: 'تم الحفظ', changePassword: 'تغيير كلمة السر', currentPassword: 'كلمة السر الحالية',
    newPassword: 'كلمة السر الجديدة', repeatPassword: 'كلمة السر الجديدة مرة ثانية',
    passwordChanged: 'تم تغيير كلمة السر. الأجهزة الثانية طلعت من الحساب.',
    wrongCurrent: 'كلمة السر الحالية مش صحيحة.', tooShort: 'لازم تكون ٨ أحرف على الأقل.',
    mismatch: 'كلمة السر الجديدة مش نفسها بالمرتين.', logout: 'تسجيل الخروج',
    connecting: 'جارٍ الاتصال…', offline: 'ما في اتصال. عم نحاول مرة ثانية…', somethingWrong: 'صار في خطأ. جرّب مرة ثانية.',
    photo: 'صورة', voiceMessage: 'رسالة صوتية', voiceWithTime: 'رسالة صوتية ({d})',
    photoGone: 'الصورة اختفت', voiceGone: 'الرسالة الصوتية اختفت',
    goneIn: 'تختفي بعد {time}', timeLeft: 'باقي {time}',
    hours: { zero: '{n} ساعة', one: 'ساعة', two: 'ساعتين', few: '{n} ساعات', many: '{n} ساعة', other: '{n} ساعة' },
    minutes: { zero: '{n} دقيقة', one: 'دقيقة', two: 'دقيقتين', few: '{n} دقائق', many: '{n} دقيقة', other: '{n} دقيقة' },
    sendPhoto: 'أرسل صورة', recordVoice: 'سجّل رسالة صوتية', recording: 'جارٍ التسجيل',
    stopRecording: 'أوقف التسجيل', deleteRecording: 'احذف التسجيل', listen: 'اسمع', pause: 'إيقاف مؤقت',
    playVoice: 'شغّل رسالة {name} الصوتية، {d}', sending: 'جارٍ الإرسال…', cancel: 'إلغاء', close: 'إغلاق',
    savePhoto: 'احفظ الصورة', saveVoice: 'احفظ الرسالة الصوتية', photoFrom: 'صورة من {name}', sendThisPhoto: 'تبعت هالصورة؟',
    mediaHint: 'الصور والرسائل الصوتية بتختفي بعد ٢٤ ساعة. اضغط «حفظ» إذا بدك تحتفظ فيها.',
    micDenied: 'لمّة ما بتقدر تستخدم المايكروفون. اسمح فيه من إعدادات المتصفح وجرّب مرة ثانية.',
    micUnsupported: 'هذا المتصفح ما بيقدر يسجّل رسائل صوتية.',
    photoUnsupported: 'ما قدرنا نفتح هالصورة. جرّب صورة ثانية.',
    tooBig: 'حجمها كبير كثير.', storageFull: 'لمّة مليانة هلأ. جرّب بكرة.',
    uploadFailed: 'ما انبعتت. تأكد من الإنترنت وجرّب مرة ثانية.',
    playFailed: 'هالرسالة الصوتية ما بتشتغل هون.', alreadyGone: 'هذا اختفى بعد ٢٤ ساعة.',
    voiceLimit: 'الرسالة الصوتية لحد ٥ دقائق.',
  },
  de: {
    name: 'Deutsch', dir: 'ltr', locale: 'de-DE', langLabel: 'Sprache',
    tagline: 'Die Familie, zusammen, wo immer ihr seid.', user: 'Benutzername', pass: 'Passwort',
    show: 'Passwort anzeigen', hide: 'Passwort verbergen', login: 'Anmelden', loggingIn: 'Anmelden…',
    noAccount: 'Noch kein Konto? Frag Mazen, ob er dich hinzufügt.',
    mapLabel: 'Ein sich drehender Globus, auf dem eine Nachricht zwischen Gießen und Amman reist',
    wrongLogin: 'Benutzername oder Passwort ist falsch.', tooMany: 'Zu viele falsche Versuche. Warte 15 Minuten.',
    cantReach: 'Lamma ist nicht erreichbar. Prüfe deine Internetverbindung.', waking: 'Lamma wird geweckt. Das kann bis zu einer Minute dauern.',
    chats: 'Chats', settings: 'Einstellungen', search: 'Suchen', searchLabel: 'Chats durchsuchen',
    newChat: 'Neuer Chat', newGroup: 'Neue Gruppe', groups: 'Gruppen', privateChats: 'Private Chats', people: 'Leute',
    inCity: '{time} in {city}', online: 'Online', onlineCount: '{n} von {m} online',
    typing: 'schreibt…', nameTyping: '{name} schreibt…', youColon: 'Du: {text}', nameColon: '{name}: {text}',
    unread: '{n} ungelesen', noChats: 'Noch keine Chats. Starte einen mit „Neuer Chat“.', noMatches: 'Kein Chat passt zu deiner Suche.',
    noPeople: 'Außer dir ist noch niemand hier.', chooseChat: 'Wähle einen Chat aus.',
    seen: 'Gesehen', seenBy: 'Von {n} gesehen', seenAll: 'Von allen gesehen', today: 'Heute', yesterday: 'Gestern',
    message: 'Nachricht', send: 'Senden', back: 'Zurück', backToChats: 'Zurück zu den Chats', jumpDown: 'Zu neuen Nachrichten',
    sendFailed: 'Nicht gesendet, du bist offline. Die Nachricht steht noch im Feld.',
    groupInfo: 'Gruppeninfo', groupName: 'Gruppenname', choosePeople: 'Leute auswählen', createGroup: 'Gruppe erstellen',
    members: 'Mitglieder ({n})', memberYou: '{name} (du)', addPeople: 'Leute hinzufügen', add: 'Hinzufügen',
    noOneToAdd: 'Alle sind schon in dieser Gruppe.', leaveGroup: 'Gruppe verlassen', tapAgain: 'Zum Verlassen nochmal tippen',
    groupNeedsName: 'Gib der Gruppe einen Namen.', groupNeedsPeople: 'Wähle mindestens eine Person.',
    language: 'Sprache', appearance: 'Darstellung', light: 'Hell', dark: 'Dunkel', auto: 'Wie mein Handy',
    usernameLabel: 'Benutzername: {u}', yourCity: 'Deine Stadt',
    cityHint: 'Steht neben deiner Uhrzeit, damit die Familie weiß, wie spät es bei dir ist.',
    save: 'Speichern', saved: 'Gespeichert', changePassword: 'Passwort ändern', currentPassword: 'Aktuelles Passwort',
    newPassword: 'Neues Passwort', repeatPassword: 'Neues Passwort wiederholen',
    passwordChanged: 'Passwort geändert. Deine anderen Geräte wurden abgemeldet.',
    wrongCurrent: 'Dein aktuelles Passwort stimmt nicht.', tooShort: 'Mindestens 8 Zeichen.',
    mismatch: 'Die neuen Passwörter sind nicht gleich.', logout: 'Abmelden',
    connecting: 'Verbinde…', offline: 'Keine Verbindung. Neuer Versuch läuft…', somethingWrong: 'Etwas ist schiefgelaufen. Versuch es nochmal.',
    photo: 'Foto', voiceMessage: 'Sprachnachricht', voiceWithTime: 'Sprachnachricht ({d})',
    photoGone: 'Foto abgelaufen', voiceGone: 'Sprachnachricht abgelaufen',
    goneIn: 'Weg in {time}', timeLeft: 'Noch {time}',
    hours: { one: '{n} Std.', other: '{n} Std.' }, minutes: { one: '{n} Min.', other: '{n} Min.' },
    sendPhoto: 'Foto senden', recordVoice: 'Sprachnachricht aufnehmen', recording: 'Aufnahme läuft',
    stopRecording: 'Aufnahme beenden', deleteRecording: 'Aufnahme löschen', listen: 'Anhören', pause: 'Pause',
    playVoice: 'Sprachnachricht von {name} abspielen, {d}', sending: 'Wird gesendet…', cancel: 'Abbrechen', close: 'Schließen',
    savePhoto: 'Foto speichern', saveVoice: 'Sprachnachricht speichern', photoFrom: 'Foto von {name}', sendThisPhoto: 'Dieses Foto senden?',
    mediaHint: 'Fotos und Sprachnachrichten verschwinden nach 24 Stunden. Tippe auf „Speichern“, um eins zu behalten.',
    micDenied: 'Lamma darf dein Mikrofon nicht benutzen. Erlaube es in den Browser-Einstellungen und versuch es nochmal.',
    micUnsupported: 'Dieser Browser kann keine Sprachnachrichten aufnehmen.',
    photoUnsupported: 'Dieses Foto lässt sich nicht öffnen. Versuch ein anderes.',
    tooBig: 'Das ist zu groß zum Senden.', storageFull: 'Lamma ist gerade voll. Versuch es morgen nochmal.',
    uploadFailed: 'Senden fehlgeschlagen. Prüfe dein Internet und versuch es nochmal.',
    playFailed: 'Diese Sprachnachricht lässt sich hier nicht abspielen.', alreadyGone: 'Das ist nach 24 Stunden verschwunden.',
    voiceLimit: 'Sprachnachrichten dürfen bis zu 5 Minuten lang sein.',
  },
};

// City names people are likely to see, in each language
const CITY_NAMES = {
  'gießen': { en: 'Gießen', ar: 'غيسن', de: 'Gießen' },
  giessen: { en: 'Gießen', ar: 'غيسن', de: 'Gießen' },
  amman: { en: 'Amman', ar: 'عمّان', de: 'Amman' },
  berlin: { en: 'Berlin', ar: 'برلين', de: 'Berlin' },
  frankfurt: { en: 'Frankfurt', ar: 'فرانكفورت', de: 'Frankfurt' },
  irbid: { en: 'Irbid', ar: 'إربد', de: 'Irbid' },
  zarqa: { en: 'Zarqa', ar: 'الزرقاء', de: 'Zarqa' },
};

function safeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeSet(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* private mode */ } }

const I18N = (() => {
  const codes = Object.keys(TEXT);
  let lang = safeGet('lamma.lang');
  if (!codes.includes(lang)) {
    const wanted = (navigator.languages || [navigator.language || 'en']).map((l) => l.slice(0, 2).toLowerCase());
    lang = wanted.find((c) => codes.includes(c)) || 'en';
  }
  const pack = () => TEXT[lang];
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const daysAgo = (date) => {
    const a = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const now = new Date();
    const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((b - a) / 86400000);
  };

  const api = {
    codes,
    get lang() { return lang; },
    get dir() { return pack().dir; },
    get locale() { return pack().locale; },
    nameOf: (code) => TEXT[code].name,
    set(code) {
      if (!codes.includes(code)) return;
      lang = code;
      safeSet('lamma.lang', code);
      api.apply();
    },
    apply() {
      document.documentElement.lang = lang;
      document.documentElement.dir = pack().dir;
    },
    t(key, vars) {
      let s = pack()[key] ?? TEXT.en[key] ?? key;
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
      return s;
    },
    num: (n) => new Intl.NumberFormat(pack().locale).format(n),
    // "4:40 am" / "٤:٤٠ ص" / "4:40"
    time(date, timeZone) {
      try {
        const s = new Intl.DateTimeFormat(pack().locale, { hour: 'numeric', minute: '2-digit', timeZone }).format(date);
        return lang === 'en' ? s.toLowerCase() : s;
      } catch (e) {
        return '';
      }
    },
    hourIn(timeZone) {
      try {
        return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(new Date()));
      } catch (e) {
        return new Date().getHours();
      }
    },
    // Separator in a chat: Today / Yesterday / Monday / 3 Dec 2025
    day(date) {
      const ago = daysAgo(date);
      if (ago === 0) return api.t('today');
      if (ago === 1) return api.t('yesterday');
      const opts = ago < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' };
      if (ago >= 7 && date.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
      return new Intl.DateTimeFormat(pack().locale, opts).format(date);
    },
    // Time in the chat list: 6:40 am / Yesterday / Mon / 3 Dec
    short(date) {
      const ago = daysAgo(date);
      if (ago === 0) return api.time(date);
      if (ago === 1) return api.t('yesterday');
      const opts = ago < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' };
      return new Intl.DateTimeFormat(pack().locale, opts).format(date);
    },
    sameDay,
    // "23 h" / "٣ ساعات" / "23 Std." - Arabic has six plural forms, so the browser picks the right one
    plural(key, n) {
      const forms = pack()[key] || TEXT.en[key];
      const form = forms[new Intl.PluralRules(pack().locale).select(n)] ?? forms.other;
      return form.replace('{n}', api.num(n));
    },
    // 0:18, 4:05
    duration(ms) {
      const total = Math.max(0, Math.round((ms || 0) / 1000));
      const two = new Intl.NumberFormat(pack().locale, { minimumIntegerDigits: 2 });
      return `${api.num(Math.floor(total / 60))}:${two.format(total % 60)}`;
    },
    city(name) {
      if (!name) return '';
      const known = CITY_NAMES[name.trim().toLowerCase()];
      return known ? known[lang] : name;
    },
    cityFromZone: (tz) => (tz ? api.city(tz.split('/').pop().replace(/_/g, ' ')) : ''),
  };
  api.apply();
  return api;
})();
const t = I18N.t;

// Fill in every element marked with data-i18n (text), data-i18n-placeholder or data-i18n-label (aria-label)
function translatePage(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
}

// ---------- Light / dark ----------

const Theme = {
  get choice() {
    const c = safeGet('lamma.theme');
    return c === 'light' || c === 'dark' ? c : 'auto';
  },
  set(choice) {
    safeSet('lamma.theme', choice);
    Theme.apply();
  },
  get isDark() {
    const c = Theme.choice;
    return c === 'dark' || (c === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  },
  apply() {
    const c = Theme.choice;
    if (c === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = c;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = Theme.isDark ? '#17181B' : '#ECE9E3';
  },
};
Theme.apply();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => Theme.apply());

// ---------- Building the page ----------

// h('div', {class: 'row', onClick: fn}, 'text', child) - text is always inserted as text, never as HTML
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

// Our own fixed icons (no user data in them)
const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  forward: '<path d="M9 5l7 7-7 7"/>',
  more: '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  send: '<path d="M4.5 12h13M12.5 6l6 6-6 6"/>',
  group: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.6 14.6c1.8.7 3 2.4 3.4 4.9"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  lock: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9s1.3-6.4 3.9-9z"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6"/><path d="M4 20L20 4"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8l1-12M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  save: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
};

function icon(name, cls = '') {
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg class="icon ${cls}" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return tpl.content.firstChild;
}
