// The words of the e-mails. d = what the database wrote down, site = address of the classroom, admin = address of the administrator.
const day = (x, l) => new Date(x + 'T12:00:00Z').toLocaleDateString(l === 'sl' ? 'sl-SI' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const T = {
  en: {
    hi: n => (n ? `Hello ${n},` : 'Hello,'), what: { trial: 'free trial', order: 'licences' }, foot: 'This message was sent automatically.',
    approved: (d, s) => [`RoboDisce: ${T.en.what[d.kind]}`, `Your ${T.en.what[d.kind]} for RoboDisce: ${d.n} students, until ${day(d.date, 'en')}.\n\nOpen the page and sign in with this e-mail address. Without a password yet, choose "First time here". Then create your class:\n${s}\n\nThe first teacher is the admin of the school and can add other teachers. Your students sign in with their school e-mail.`],
    teacher: (d, s) => ['RoboDisce: you are a teacher', `${d.school} added you as a teacher in RoboDisce, the online classroom for robot programming.\n\nOpen the page and sign in with this e-mail address. Without a password yet, choose "First time here":\n${s}\n\nIf you do not know this school, ignore this message.`],
    request: (d, s, a) => [`RoboDisce: ${d.school}`, `New request: ${T.en.what[d.kind]}, ${d.n} students.\n${d.school}\n${d.name}, ${d.mail}\n\n${a}`],
    ends: (d, s) => ['RoboDisce: your licence', `The licence of ${d.school} for RoboDisce runs until ${day(d.date, 'en')}. Nothing is deleted after that day.\n\nYou can order the next one on your profile, "Order licences":\n${s}`],
    ends_admin: (d, s, a) => [`RoboDisce: ${d.school}, licence ends`, `The licence of ${d.school} runs until ${day(d.date, 'en')}.\n\n${a}`],
  },
  sl: {
    hi: n => (n ? `Pozdravljeni, ${n},` : 'Pozdravljeni,'), what: { trial: 'brezplačni preizkus', order: 'licence' }, foot: 'To sporočilo je bilo poslano samodejno.',
    approved: (d, s) => [`RoboDisce: ${T.sl.what[d.kind]}`, `RoboDisce, ${T.sl.what[d.kind]}: število učencev: ${d.n}, velja do ${day(d.date, 'sl')}.\n\nOdprite stran in se prijavite s tem e-naslovom. Če gesla še nimate, izberite »Prvič tukaj«. Nato ustvarite razred:\n${s}\n\nPrvi učitelj je skrbnik šole in lahko doda druge učitelje. Učenci se prijavijo s šolskim e-naslovom.`],
    teacher: (d, s) => ['RoboDisce: dodani ste kot učitelj', `${d.school} vas je dodala kot učitelja v RoboDisce, spletno učilnico za programiranje robotov.\n\nOdprite stran in se prijavite s tem e-naslovom. Če gesla še nimate, izberite »Prvič tukaj«:\n${s}\n\nČe te šole ne poznate, sporočilo prezrite.`],
    request: (d, s, a) => [`RoboDisce: ${d.school}`, `Nova prošnja: ${T.sl.what[d.kind]}, število učencev: ${d.n}.\n${d.school}\n${d.name}, ${d.mail}\n\n${a}`],
    ends: (d, s) => ['RoboDisce: vaša licenca', `Licenca šole ${d.school} za RoboDisce velja do ${day(d.date, 'sl')}. Po tem dnevu se nič ne izbriše.\n\nNaslednjo lahko naročite na svojem profilu, »Naroči licence«:\n${s}`],
    ends_admin: (d, s, a) => [`RoboDisce: ${d.school}, licenca poteče`, `Licenca šole ${d.school} velja do ${day(d.date, 'sl')}.\n\n${a}`],
  },
};
export function write(m, site, admin) {
  const t = T[m.locale] || T.en, [subject, body] = t[m.kind](m.data, site, admin);
  return { subject, text: `${/^(request|ends_admin)$/.test(m.kind) ? '' : t.hi(m.data.name) + '\n\n'}${body}\n\n--\nRoboDisce\n${t.foot}\n` };
}
