// All texts of the classroom in English and Slovenian. Touches no browser object while it loads.
// App.t(key, values) gives the text of the present language, {name} is replaced by values.name.
'use strict';
window.App = window.App || {};
(function () {
  const en = {
    // sign-in
    signIn: 'Sign in', withMicrosoft: 'Sign in with Microsoft', withGoogle: 'Sign in with Google', withEmail: 'Sign in with e-mail',
    email: 'E-mail', sendCode: 'Send code', checkMail: 'Check your e-mail', codeFromMail: 'Code from the e-mail', newCode: 'Send a new code', back: 'Back',
    pause: 'Pause', play: 'Play', robotAlt: 'Robot arm putting parts into a bin', privacy: 'Privacy',
    // joining
    joinTitle: 'Join your class', classCode: 'Class code', join: 'Join', invited: 'Invitation', no: 'No', createTitle: 'Create a class', className: 'Name of the class', create: 'Create',
    // frame
    menu: 'Main', home: 'Home', tasks: 'Tasks', students: 'Students', settings: 'Settings', licences: 'Licences', teacherEntry: 'Teacher', profile: 'Profile', hi: 'Hi, {name}', class: 'Class',
    cancel: 'Cancel', save: 'Save', ok: 'OK', edit: 'Edit', done: 'Done', add: 'Add', copy: 'Copy', copied: 'Copied.', saved: 'Saved.', loading: 'Loading', again: 'Try again',
    // student
    nextTask: 'Next task', openTask: 'Open task', due: 'Due {date}', points: 'Points', of: 'of {n}', tests: 'Tests', todo: 'To do', grades: 'Grades', show: 'Show {name}',
    progress: '{done} of {all} done', progressWait: '{done} of {all} done, {wait} waiting', minutes: '{n} minutes', noTasks: 'No tasks yet.', noTodo: 'Nothing to do.', handedInAt: 'Handed in {date}', late: 'Late',
    sNew: 'Not started', sStarted: 'Started', sWaiting: 'Waiting', sRedo: 'Change needed', sOver: 'Time is over',
    testTitle: 'Start the test?', testText: 'The test takes {n} minutes. The time starts now.', start: 'Start',
    tasksDone: 'tasks done', pointsSmall: 'points', average: 'average grade', results: 'Results', task: 'Task', grade: 'Grade', fromTeacher: 'From your teacher',
    leave: 'Leave this class', leaveTitle: 'Leave {name}?', leaveText: 'You can come back only with the class code.',
    // profile
    photo: 'Photo', addPhoto: 'Add photo', changePhoto: 'Change photo', removePhoto: 'Remove photo', signOut: 'Sign out', name: 'Name', language: 'Language', signInWays: 'Sign-in', connected: 'Connected', connect: 'Connect',
    stay: 'Stay signed in', myData: 'My data', download: 'Download my data', deleteMe: 'Delete my account', deleteTitle: 'Delete your account?', deleteText: 'Your programs, points and grades are deleted for ever. Type {word}.', deleteWord: 'DELETE', delete: 'Delete',
    teacher: 'Teacher', administrator: 'Administrator', unsentTitle: 'Sign out?', unsentText: 'A program has not reached the server yet. If you sign out, the last changes are lost.', signOutAnyway: 'Sign out anyway',
    // teacher
    newTask: 'New task', toReview: 'To review', handedIn: 'Handed in', review: 'Review', nothingToReview: 'Nothing to review.', today: 'Today', yesterday: 'Yesterday', daysAgo: '{n} days ago', nOfM: '{n} of {m}',
    student: 'Student', total: 'Total', downloadPoints: 'Download points', addStudents: 'Add students', sentBack: 'Sent back', noStudents: 'No students yet.', removeStudent: 'Remove {name}', removeTitle: 'Remove {name}?', removeText: 'The programs and points stay, but {name} no longer sees this class.', remove: 'Remove', allPoints: 'Points of all students',
    robotCell: 'Robot cell', taskText: 'Task', type: 'Type', typeTask: 'Task', typeTest: 'Test', dueLabel: 'Due', attempts: 'Attempts', noLimit: 'No limit', minutesLabel: 'Minutes', checked: 'Checked automatically', pointsFor: 'Points: {name}', openArm: 'Open in ArmCtrl', give: 'Give to class', given: 'The class has the task now.', hint: 'Hint',
    copyInvite: 'Copy invite link', orMails: 'Or add school e-mails', perLine: 'One address per line', mailsAdded: 'Added: {n}', invitedOpen: 'Invited, not here yet: {n}', newCodeBtn: 'Replace code', newCodeTitle: 'Replace the class code?', newCodeText: 'The old code and the old link stop working.', replace: 'Replace',
    see: 'Students see', photos: 'Profile photos', others: 'Other classrooms', copyLink: 'Copy link', classes: 'Classes', newClass: 'New class', archive: 'Archive', archiveTitle: 'Archive {name}?', archiveText: 'Nothing can be handed in any more. You can open the class again.', archived: 'Archived', openAgain: 'Open again', openTitle: 'Open {name} again?', openText: 'The students can hand in again.', deleteClass: 'Delete {name}?', deleteClassText: 'All tasks, programs and points of this class are deleted for ever.',
    // administrator
    school: 'School', schools: 'Schools', until: 'Until', state: 'State', active: 'Active', ended: 'Ended', off: 'Off', starts: 'Starts {date}', none: 'None', teacherCode: 'Teacher code', codeOnce: 'Valid for 30 days and one person. It is shown only now.', newSchool: 'New school', licence: 'Licence', planBeta: 'Beta, free', planSchool: 'School, paid by invoice', note: 'Note', invoice: 'Invoice number', from: 'From', teachers: 'Teachers', removeTeacher: 'Remove {name} as a teacher?', removeTeacherText: 'The classes are archived and the seats are free again.',
    // errors
    eAny: 'That did not work. Try again.', eNet: 'No connection.', eNoServer: 'The classroom is not set up yet.', eMail: 'Enter an e-mail address.', eMailCode: 'This code is wrong or too old. Send a new one.', eMailWait: 'Wait 20 seconds, then send a new code.', eEmpty: 'Fill in this field.',
    eNoClass: 'There is no class with this code. Ask your teacher.', eFull: 'This class is full. Ask your teacher.', eTries: 'Too many tries. Wait 10 minutes.', eTeacherCode: 'This teacher code is wrong or too old.', eNoInvite: 'There is no invitation.', eSeats: 'There are more students than seats in the licence.', eEnded: 'The licence of this school has ended. Free is 1 class with 5 students.', eOneClass: 'Without a licence you can have 1 class.', eClosed: 'This class is closed.', eTime: 'Time is over.', eTestDone: 'You have already done this test.', eNotOpen: 'The test is not open yet.', eDeleteClasses: 'Delete your classes first.', eOldClasses: 'Delete old classes first.', eTasks: 'You can have 200 own tasks.', eClassTasks: 'A class can have 200 tasks.', eMails: 'At most 200 addresses at once.', eNotYours: 'This is not your class.', ePhoto: 'This picture can\'t be used.', ePointsSum: 'Choose at least one check with points.', eMinutes: 'Enter 5 to 240 minutes.', eDate: 'Choose a day in the future.', eWord: 'Type {word}.',
    // ready-made tasks
    'task_move-axes': 'Move every axis', 'task_joint-or-line': 'Joint or straight line', 'task_weld-seam': 'Weld a straight seam', 'task_three-parts': 'Three parts into the bin', 'task_stack-boxes': 'Stack four boxes', 'task_find-mistakes': 'Find the mistakes',
  };
  const sl = {
    signIn: 'Prijava', withMicrosoft: 'Prijava z Microsoftom', withGoogle: 'Prijava z Googlom', withEmail: 'Prijava z e-pošto',
    email: 'E-pošta', sendCode: 'Pošlji kodo', checkMail: 'Poglej e-pošto', codeFromMail: 'Koda iz e-pošte', newCode: 'Pošlji novo kodo', back: 'Nazaj',
    pause: 'Ustavi', play: 'Predvajaj', robotAlt: 'Robotska roka daje kose v zaboj', privacy: 'Zasebnost',
    joinTitle: 'Pridruži se razredu', classCode: 'Koda razreda', join: 'Pridruži se', invited: 'Povabilo', no: 'Ne', createTitle: 'Ustvari razred', className: 'Ime razreda', create: 'Ustvari',
    menu: 'Glavni meni', home: 'Domov', tasks: 'Naloge', students: 'Učenci', settings: 'Nastavitve', licences: 'Licence', teacherEntry: 'Učitelj', profile: 'Profil', hi: 'Živjo, {name}', class: 'Razred',
    cancel: 'Prekliči', save: 'Shrani', ok: 'V redu', edit: 'Uredi', done: 'Končano', add: 'Dodaj', copy: 'Kopiraj', copied: 'Kopirano.', saved: 'Shranjeno.', loading: 'Nalaganje', again: 'Poskusi znova',
    nextTask: 'Naslednja naloga', openTask: 'Odpri nalogo', due: 'Rok: {date}', points: 'Točke', of: 'od {n}', tests: 'Testi', todo: 'Za narediti', grades: 'Ocene', show: 'Pokaži: {name}',
    progress: 'Končano: {done} od {all}', progressWait: 'Končano: {done} od {all}, čaka: {wait}', minutes: 'Minut: {n}', noTasks: 'Nalog še ni.', noTodo: 'Vse je narejeno.', handedInAt: 'Oddano {date}', late: 'Zamuda',
    sNew: 'Ni začeto', sStarted: 'Začeto', sWaiting: 'Čaka', sRedo: 'Treba popraviti', sOver: 'Čas je potekel',
    testTitle: 'Začneš test?', testText: 'Čas za test: {n} min. Čas začne teči zdaj.', start: 'Začni',
    tasksDone: 'končanih nalog', pointsSmall: 'točk', average: 'povprečna ocena', results: 'Rezultati', task: 'Naloga', grade: 'Ocena', fromTeacher: 'Od učitelja',
    leave: 'Zapusti razred', leaveTitle: 'Zapustiš razred {name}?', leaveText: 'Nazaj lahko prideš samo s kodo razreda.',
    photo: 'Slika', addPhoto: 'Dodaj sliko', changePhoto: 'Zamenjaj sliko', removePhoto: 'Odstrani sliko', signOut: 'Odjava', name: 'Ime', language: 'Jezik', signInWays: 'Prijava', connected: 'Povezano', connect: 'Poveži',
    stay: 'Ostani prijavljen/-a', myData: 'Moji podatki', download: 'Prenesi moje podatke', deleteMe: 'Izbriši moj račun', deleteTitle: 'Izbrišem račun?', deleteText: 'Programi, točke in ocene bodo za vedno izbrisani. Vpiši {word}.', deleteWord: 'IZBRIŠI', delete: 'Izbriši',
    teacher: 'Učitelj/-ica', administrator: 'Administrator', unsentTitle: 'Odjava?', unsentText: 'En program še ni prišel do strežnika. Če se odjaviš, bodo zadnje spremembe izgubljene.', signOutAnyway: 'Vseeno odjavi',
    newTask: 'Nova naloga', toReview: 'Za pregled', handedIn: 'Oddano', review: 'Preglej', nothingToReview: 'Ni ničesar za pregled.', today: 'Danes', yesterday: 'Včeraj', daysAgo: 'Pred {n} dnevi', nOfM: '{n} od {m}',
    student: 'Učenec', total: 'Skupaj', downloadPoints: 'Prenesi točke', addStudents: 'Dodaj učence', sentBack: 'Vrnjeno v popravek', noStudents: 'Učencev še ni.', removeStudent: 'Odstrani: {name}', removeTitle: 'Odstranim: {name}?', removeText: 'Programi in točke ostanejo, {name} pa razreda ne vidi več.', remove: 'Odstrani', allPoints: 'Točke vseh učencev',
    robotCell: 'Robotska celica', taskText: 'Naloga', type: 'Vrsta', typeTask: 'Naloga', typeTest: 'Test', dueLabel: 'Rok', attempts: 'Poskusi', noLimit: 'Brez omejitve', minutesLabel: 'Minute', checked: 'Samodejno preverjanje', pointsFor: 'Točke: {name}', openArm: 'Odpri v ArmCtrl', give: 'Daj razredu', given: 'Razred je dobil nalogo.', hint: 'Namig',
    copyInvite: 'Kopiraj povezavo', orMails: 'Ali dodaj šolske e-naslove', perLine: 'En naslov v vrstico', mailsAdded: 'Dodano: {n}', invitedOpen: 'Povabljeni, ki jih še ni: {n}', newCodeBtn: 'Zamenjaj kodo', newCodeTitle: 'Zamenjam kodo razreda?', newCodeText: 'Stara koda in stara povezava ne bosta več delovali.', replace: 'Zamenjaj',
    see: 'Učenci vidijo', photos: 'Slike profilov', others: 'Druge učilnice', copyLink: 'Kopiraj povezavo', classes: 'Razredi', newClass: 'Nov razred', archive: 'Arhiviraj', archiveTitle: 'Arhiviram razred {name}?', archiveText: 'Oddaja ne bo več mogoča. Razred lahko znova odpreš.', archived: 'Arhivirano', openAgain: 'Znova odpri', openTitle: 'Znova odprem razred {name}?', openText: 'Učenci bodo spet lahko oddajali.', deleteClass: 'Izbrišem razred {name}?', deleteClassText: 'Vse naloge, programi in točke tega razreda bodo za vedno izbrisani.',
    school: 'Šola', schools: 'Šole', until: 'Do', state: 'Stanje', active: 'Aktivna', ended: 'Potekla', off: 'Izklopljena', starts: 'Začne se {date}', none: 'Brez', teacherCode: 'Koda za učitelja', codeOnce: 'Velja 30 dni za eno osebo. Prikazana je samo zdaj.', newSchool: 'Nova šola', licence: 'Licenca', planBeta: 'Beta, brezplačno', planSchool: 'Šola, plačilo po računu', note: 'Opomba', invoice: 'Številka računa', from: 'Od', teachers: 'Učitelji', removeTeacher: 'Odstranim učitelja: {name}?', removeTeacherText: 'Razredi bodo arhivirani, mesta pa spet prosta.',
    eAny: 'Ni uspelo. Poskusi znova.', eNet: 'Ni povezave.', eNoServer: 'Učilnica še ni nastavljena.', eMail: 'Vpiši e-naslov.', eMailCode: 'Koda je napačna ali prestara. Pošlji novo.', eMailWait: 'Počakaj 20 sekund, nato pošlji novo kodo.', eEmpty: 'Izpolni to polje.',
    eNoClass: 'Razreda s to kodo ni. Vprašaj učitelja.', eFull: 'Razred je poln. Vprašaj učitelja.', eTries: 'Preveč poskusov. Počakaj 10 minut.', eTeacherCode: 'Koda za učitelja je napačna ali prestara.', eNoInvite: 'Povabila ni.', eSeats: 'Učencev je več, kot je mest v licenci.', eEnded: 'Licenca te šole je potekla. Brezplačno: 1 razred s 5 učenci.', eOneClass: 'Brez licence imaš lahko 1 razred.', eClosed: 'Ta razred je zaprt.', eTime: 'Čas je potekel.', eTestDone: 'Ta test je že opravljen.', eNotOpen: 'Test še ni odprt.', eDeleteClasses: 'Najprej izbriši svoje razrede.', eOldClasses: 'Najprej izbriši stare razrede.', eTasks: 'Imaš lahko 200 svojih nalog.', eClassTasks: 'Razred ima lahko 200 nalog.', eMails: 'Največ 200 naslovov naenkrat.', eNotYours: 'To ni tvoj razred.', ePhoto: 'Te slike ni mogoče uporabiti.', ePointsSum: 'Izberi vsaj eno preverjanje s točkami.', eMinutes: 'Vpiši od 5 do 240 minut.', eDate: 'Izberi dan v prihodnosti.', eWord: 'Vpiši {word}.',
    'task_move-axes': 'Premakni vsako os', 'task_joint-or-line': 'Sklepno ali naravnost', 'task_weld-seam': 'Zvari raven zvar', 'task_three-parts': 'Trije kosi v zaboj', 'task_stack-boxes': 'Zloži štiri škatle', 'task_find-mistakes': 'Poišči napake',
  };
  // the database answers in English: this table finds the text of the present language
  const ERRORS = [
    [/no class with this code/, 'eNoClass'], [/class is full/, 'eFull'], [/Too many tries/, 'eTries'], [/teacher code is wrong/, 'eTeacherCode'], [/no invitation/, 'eNoInvite'], [/more students than seats/, 'eSeats'],
    [/licence of this school has ended/, 'eEnded'], [/Without a licence/, 'eOneClass'], [/class is closed/, 'eClosed'], [/Time is over/, 'eTime'], [/already done this test/, 'eTestDone'], [/not open yet/, 'eNotOpen'],
    [/Delete your classes first/, 'eDeleteClasses'], [/Delete old classes/, 'eOldClasses'], [/200 own tasks/, 'eTasks'], [/class can have 200 tasks/, 'eClassTasks'], [/200 addresses/, 'eMails'], [/not your class/, 'eNotYours'],
    [/request this after|over_email_send_rate_limit/, 'eMailWait'], [/Failed to fetch|NetworkError|Load failed|fetch failed/i, 'eNet'],
  ];
  App.SchoolTexts = { en, sl };
  App.lang = 'en';
  App.t = (key, values = {}) => String((App.SchoolTexts[App.lang] || en)[key] || en[key] || key).replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
  App.errKey = e => { const m = String((e && (e.message || e.error)) || e || ''), x = ERRORS.find(([re]) => re.test(m)); return x ? x[1] : null; };
  App.errText = e => { if (e && e.key) return App.t(e.key, e.values); return App.t(App.errKey(e) || 'eAny'); };
  // ready-made tasks have both languages, a teacher's own task keeps the teacher's words
  App.taskTitle = a => (a.slug && en['task_' + a.slug] ? App.t('task_' + a.slug) : a.title);
})();
