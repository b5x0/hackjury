// Each entry is [English, French, Arabic]. To add a language, add a column
// and list it in LANGS.
export const LANGS = { en: 'English', fr: 'Français', ar: 'العربية' };

const TEXT = {
  tagline: ['Fair judging for hackathons', 'Un jury équitable pour vos hackathons', 'تحكيم عادل للهاكاثونات'],
  events: ['Events', 'Événements', 'الفعاليات'],
  noEvents: ['No events yet.', 'Aucun événement pour le moment.', 'لا توجد فعاليات بعد.'],
  organizer: ['Organizer', 'Organisateur', 'المنظّم'],
  password: ['Password', 'Mot de passe', 'كلمة السر'],
  login: ['Sign in', 'Se connecter', 'تسجيل الدخول'],
  logout: ['Sign out', 'Se déconnecter', 'تسجيل الخروج'],
  wrongPassword: ['Wrong password.', 'Mot de passe incorrect.', 'كلمة السر غير صحيحة.'],
  tooMany: ['Too many attempts. Wait a minute and try again.', 'Trop de tentatives. Réessayez dans une minute.', 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.'],
  newEvent: ['New event', 'Nouvel événement', 'فعالية جديدة'],
  eventName: ['Event name', "Nom de l'événement", 'اسم الفعالية'],
  description: ['Description', 'Description', 'الوصف'],
  create: ['Create event', "Créer l'événement", 'إنشاء الفعالية'],
  save: ['Save', 'Enregistrer', 'حفظ'],
  saved: ['Saved.', 'Enregistré.', 'تم الحفظ.'],
  add: ['Add', 'Ajouter', 'إضافة'],
  remove: ['Remove', 'Supprimer', 'حذف'],
  settings: ['Settings', 'Paramètres', 'الإعدادات'],
  submissionsOpen: ['Teams can submit and edit projects', 'Les équipes peuvent soumettre et modifier', 'يمكن للفرق إرسال المشاريع وتعديلها'],
  judgingOpen: ['Judges can score', 'Les jurés peuvent noter', 'يمكن للحكّام التقييم'],
  published: ['Leaderboard is public', 'Le classement est public', 'الترتيب متاح للجميع'],
  adjust: ['Correct for strict and generous judges', 'Compenser la sévérité ou la générosité des jurés', 'تصحيح أثر الحكّام المتشدّدين أو المتساهلين'],
  adjustHelp: ['Compares judges on the projects they both scored. Useful when each judge sees only some projects.', "Compare les jurés sur les projets qu'ils ont notés en commun. Utile quand chacun ne voit qu'une partie des projets.", 'يقارن الحكّام في المشاريع التي قيّموها معًا. مفيد عندما يرى كل حكم بعض المشاريع فقط.'],
  deadline: ['Submission deadline', 'Date limite de soumission', 'آخر أجل لإرسال المشاريع'],
  deadlineIs: ['Submission deadline:', 'Date limite de soumission\u00a0:', 'آخر أجل لإرسال المشاريع:'],
  deadlineHelp: ['optional, empty for none', 'facultatif, vide si aucune', 'اختياري، اتركه فارغًا إن لم يوجد'],
  timeZone: ['Time zone', 'Fuseau horaire', 'المنطقة الزمنية'],
  timeLeft: ['Time left:', 'Temps restant\u00a0:', 'الوقت المتبقي:'],
  presenter: ['Presenter view', 'Vue de présentation', 'العرض على الشاشة'],
  noScores: ['No scores yet.', 'Aucune note pour le moment.', 'لا توجد تقييمات بعد.'],
  criteria: ['Criteria', 'Critères', 'معايير التقييم'],
  criterion: ['Criterion', 'Critère', 'المعيار'],
  maxPoints: ['Max points', 'Points max', 'الحدّ الأقصى للنقاط'],
  weight: ['Weight', 'Poids', 'الوزن'],
  weightHelp: ['Only the weight decides how much a criterion counts. Max points is just the scale judges use.', "Seul le poids décide de l'importance d'un critère. Les points max ne sont que l'échelle de notation.", 'الوزن وحده يحدّد أهمية المعيار، أمّا الحدّ الأقصى للنقاط فهو مجرّد السلّم الذي يعتمده الحكّام.'],
  criteriaLocked: ['Criteria are locked because scoring has started.', 'Les critères sont verrouillés car la notation a commencé.', 'المعايير مقفلة لأن التقييم بدأ.'],
  judges: ['Judges', 'Jury', 'الحكّام'],
  judgeCount: ['Judges:', 'Jurés\u00a0:', 'الحكّام:'],
  assignedJudges: ['Assigned judges', 'Jurés affectés', 'الحكّام المعيّنون'],
  projectCount: ['Projects:', 'Projets\u00a0:', 'المشاريع:'],
  oneJudgePerLine: ['One name per line, up to 100 characters each', 'Un nom par ligne, 100 caractères maximum chacun', 'اسم واحد في كل سطر، بحد أقصى 100 حرف لكل اسم'],
  judgeName: ['Judge name', 'Nom du juré', 'اسم الحَكَم'],
  judgeHelp: ['Send each judge their own link. No account needed. Anyone with the link can score as that judge.', "Envoyez à chaque juré son propre lien. Aucun compte requis. Toute personne ayant le lien peut noter à sa place.", 'أرسل لكل حكم رابطه الخاص. لا حاجة إلى حساب. من يملك الرابط يستطيع التقييم باسمه.'],
  qrCodes: ['QR codes', 'Codes QR', 'رموز QR'],
  qrHelp: ['Print this page and give each judge their own code. Scanning it opens their private scoring page.', 'Imprimez cette page et remettez à chaque juré son propre code. En le scannant, il ouvre sa page de notation privée.', 'اطبع هذه الصفحة وأعطِ كل حكم رمزه الخاص. مسح الرمز يفتح صفحة التقييم الخاصة به.'],
  qrLocal: ['These codes only work on this computer. Open HackJury at its public address, or set BASE_URL.', "Ces codes ne fonctionnent que sur cet ordinateur. Ouvrez HackJury à son adresse publique ou définissez BASE_URL.", 'هذه الرموز تعمل على هذا الحاسوب فقط. افتح HackJury من عنوانه العام أو اضبط BASE_URL.'],
  assign: ['Assign projects', 'Attribuer les projets', 'توزيع المشاريع'],
  assignHelp: ['Tick the projects each judge should score. A judge with nothing ticked sees every project. Scores already given still count if you untick a project.', "Cochez les projets que chaque juré doit noter. Un juré sans aucune case cochée voit tous les projets. Les notes déjà données comptent toujours si vous décochez un projet.", 'حدّد المشاريع التي يقيّمها كل حكم. الحكم الذي لم يُحدَّد له أي مشروع يرى كل المشاريع. التقييمات السابقة تبقى محسوبة حتى لو ألغيت تحديد المشروع.'],
  assignEmpty: ['Add at least one judge and one project first.', "Ajoutez d'abord au moins un juré et un projet.", 'أضف أولًا حكمًا واحدًا ومشروعًا واحدًا على الأقل.'],
  copy: ['Copy link', 'Copier le lien', 'نسخ الرابط'],
  copied: ['Copied', 'Copié', 'تم النسخ'],
  disable: ['Disable', 'Désactiver', 'تعطيل'],
  enable: ['Enable', 'Activer', 'تفعيل'],
  removeJudge: ['Remove this judge and all their scores?', 'Supprimer ce juré et toutes ses notes\u00a0?', 'حذف هذا الحكم وكل تقييماته؟'],
  projects: ['Projects', 'Projets', 'المشاريع'],
  noProjects: ['No projects yet.', 'Aucun projet pour le moment.', 'لا توجد مشاريع بعد.'],
  removeProject: ['Remove this project and its scores?', 'Supprimer ce projet et ses notes\u00a0?', 'حذف هذا المشروع وتقييماته؟'],
  leaderboard: ['Leaderboard', 'Classement', 'الترتيب'],
  notPublished: ['The results are not public yet.', 'Les résultats ne sont pas encore publics.', 'النتائج ليست متاحة بعد.'],
  score: ['Score', 'Note', 'النتيجة'],
  average: ['Average', 'Moyenne', 'المعدّل'],
  exportCsv: ['Download CSV', 'Télécharger le CSV', 'تنزيل CSV'],
  publicPage: ['Public page', 'Page publique', 'الصفحة العامة'],
  submit: ['Submit a project', 'Soumettre un projet', 'إرسال مشروع'],
  submissionsClosed: ['Submissions are closed.', 'Les soumissions sont closes.', 'باب إرسال المشاريع مغلق.'],
  title: ['Project name', 'Nom du projet', 'اسم المشروع'],
  team: ['Team name', "Nom de l'équipe", 'اسم الفريق'],
  members: ['Members', 'Membres', 'الأعضاء'],
  what: ['What does it do?', 'Que fait le projet\u00a0?', 'ماذا يفعل المشروع؟'],
  repo: ['Code link', 'Lien du code', 'رابط الكود'],
  demo: ['Demo link', 'Lien de la démo', 'رابط العرض التجريبي'],
  optional: ['optional', 'facultatif', 'اختياري'],
  editProject: ['Your project', 'Votre projet', 'مشروعكم'],
  keepLink: ['Keep this page’s link. It is the only way to edit your project.', "Gardez le lien de cette page. C'est le seul moyen de modifier votre projet.", 'احتفظوا برابط هذه الصفحة، فهو الطريقة الوحيدة لتعديل مشروعكم.'],
  hello: ['Hello', 'Bonjour', 'مرحبًا'],
  progress: ['scored', 'notés', 'تم تقييمها'],
  scored: ['Scored', 'Noté', 'تم التقييم'],
  toScore: ['To score', 'À noter', 'في الانتظار'],
  skipHelp: ['You can skip a project if you have a conflict of interest.', "Vous pouvez ignorer un projet en cas de conflit d'intérêts.", 'يمكنك تجاوز مشروع عند وجود تضارب مصالح.'],
  judgingClosed: ['Judging is closed.', 'La notation est close.', 'التقييم مغلق.'],
  notes: ['Notes for the organizers', 'Commentaires pour les organisateurs', 'ملاحظات للمنظّمين'],
  saveScore: ['Save score', 'Enregistrer la note', 'حفظ التقييم'],
  back: ['Back', 'Retour', 'رجوع'],
  deleteEvent: ['Delete event', "Supprimer l'événement", 'حذف الفعالية'],
  deleteHelp: ['Deletes all projects, judges and scores for good. Type the event name to confirm.', "Supprime définitivement les projets, le jury et les notes. Saisissez le nom de l'événement pour confirmer.", 'يحذف نهائيًا كل المشاريع والحكّام والتقييمات. اكتب اسم الفعالية للتأكيد.'],
  notFound: ['Page not found, or this link is no longer active.', "Page introuvable, ou ce lien n'est plus actif.", 'الصفحة غير موجودة، أو لم يعد هذا الرابط صالحًا.'],
  invalid: ['Please check this field:', 'Veuillez vérifier ce champ\u00a0:', 'يرجى التحقق من هذا الحقل:'],
  nameMismatch: ['The name does not match.', 'Le nom ne correspond pas.', 'الاسم غير مطابق.'],
  error: ['Something went wrong.', 'Une erreur est survenue.', 'حدث خطأ ما.'],
  c1: ['Innovation', 'Innovation', 'الابتكار'],
  c2: ['Technical work', 'Réalisation technique', 'العمل التقني'],
  c3: ['Design', 'Design', 'التصميم'],
  c4: ['Pitch', 'Pitch', 'العرض'],
};

const codes = Object.keys(LANGS);

export function translator(lang) {
  const column = codes.indexOf(lang);
  const t = (key) => {
    if (!TEXT[key]) throw new Error(`Missing text: ${key}`);
    return TEXT[key][column];
  };
  t.score = (n) => n.toLocaleString(lang === 'ar' ? 'ar-TN' : lang, { minimumFractionDigits: 1, maximumFractionDigits: 1, numberingSystem: 'latn' });
  t.lang = lang;
  return t;
}

/** Saved choice first, then the browser's languages, then English. */
export function pickLang(saved, header = '') {
  const wanted = [saved, ...header.split(',').map((p) => p.trim().slice(0, 2).toLowerCase())];
  return wanted.find((l) => codes.includes(l)) ?? 'en';
}

export const allText = TEXT;

