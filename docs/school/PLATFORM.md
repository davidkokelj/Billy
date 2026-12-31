# RoboDisce: what it does

RoboDisce is the classroom around ArmCtrl. A teacher gives a robot task. A student opens it in the browser, writes the program in the **real ArmCtrl**, checks it and hands it in. The teacher gives points.

## The most important rule: students and teachers never mix

There are two separate areas.

| Area | Addresses |
|---|---|
| Student | `#/s/home`, `#/s/tasks`, `#/s/profile`, `app.html?task=<id>` |
| Teacher | `#/t/home`, `#/t/students`, `#/t/new`, `#/t/settings`, `#/t/profile`, `app.html?task=<id>&review=<id>` |

- A student screen never links to a teacher screen, and a teacher screen never links to a student screen.
- The router checks the role before it draws anything. A student who types a teacher address lands on `#/s/home`.
- The server checks again. Hiding a button is not protection.
- Test: collect every link on every student screen. The test fails if one contains `#/t/` or `review=`. The same the other way round. Run it with every change.

There is **one course per class**. So there is no course list, no course page and no "Courses" in the menu.

## Student

The plain HTML of every screen is in `screens/`, phone pictures are `img/*-phone.png`.

### 1 Sign in (`screens/Main.html`)
![Sign in](img/Main.png)
- Four buttons with logos: Microsoft, Google, ArnesAAI, e-mail. Show only those that really work.
- No other text. E-mail sends a code with six digits (`screens/SignInMail.html`).
- Who comes from an invite link never sees the next screen. An invitation by e-mail shows "Robotics, 3. A, Ana Kovač" with **Join** and **No**. See `SIGN-IN.md`.

### 2 Join your class (`screens/JoinClass.html`)
![Join](img/JoinClass.png)
Only for people who are in no class yet. One field.

### 3 Home (`screens/StudentHome.html`)
![Home](img/StudentHome.png)
- The large block is the open task with the nearest due date.
- Blocks: Points, Tests, To do, Done, Grades. The next task is not repeated in To do.
- A block without content is not shown.
- Dark parts of the bar are finished tasks, the lighter part is handed in and waiting.
- The robot clip has a pause button.

**Edit** shows a switch on each block. The student hides or shows blocks, and **Done** closes it.

![Edit](img/StudentHome-edit.png)

- The teacher decides first (screen 11, "Students see"). What the teacher turned off does not appear in Edit either.
- Saved per person and class: `{ "hidden": ["grades"] }`. A block that is added later is visible.
- Without points, grades and tests the page looks like this, and it is still full:

![Simple](img/StudentHome-simple.png)

### 4 Tasks (`screens/StudentTasks.html`)
![Tasks](img/StudentTasks.png)
To do on the left, sorted by due date. Done on the right, newest first. States: Not started, Started, Waiting, points, Change needed. "Change needed" goes back to To do, at the top.

### 5 Task (`screens/Task.html` is only a picture)
![Task](img/Task.png)
**This is ArmCtrl itself, not a new screen.** Never build a copy of the simulator. `reference/task-mode.patch` already adds everything:
- Top bar: back to My tasks, Saved, Hand in, name. All menus and windows of the simulator stay.
- A "Task" tab on the left with the text, hints and checks.
- Saves by itself 2 seconds after the last change.
- **Check** can be used without limit. Only **Hand in** uses an attempt, and it asks once.
- On a phone the student can read the task. Programming needs a computer.

### 6 Profile (`screens/StudentProfile.html`)
![Profile](img/StudentProfile.png)
- Opened with the name at the top right.
- Photo, name, class, progress, results with the teacher's words, language, ways to sign in, sign out.
- The photo is optional, uploaded by the student, and off when the teacher or school turns photos off. Never take it from Microsoft or Google without asking.
- The last way to sign in can't be removed.
- Also needed, not drawn: download my data, delete my account. Put both at the bottom.

## Teacher

### 7 Home (`screens/TeacherHome.html`)
![Teacher home](img/TeacherHome.png)
Left: what waits for a review, newest first. Right: how many have handed in.
With more than one class, the class name in the title becomes a menu. With one class it is only a title.

### 8 Students (`screens/TeacherStudents.html`)
![Students](img/TeacherStudents.png)
One row per student, one column per task. Pink means a review is waiting. **Download points** makes a CSV file (UTF-8 with BOM and semicolons, so Excel in Slovenia opens it correctly).

### 9 New task (`screens/TeacherNewTask.html`)
![New task](img/TeacherNewTask.png)
- Choose a robot cell, write the text, set the date, choose the checks. Finished.
- **Type:** Task or Test. Ready-made tasks are public, so a test always becomes an own copy and the teacher should change it. For a test a field "Minutes" appears, and attempts are fixed at 1.
- Points per check can be changed by a click on the number.
- **Open in ArmCtrl** opens the task as a preview (`app.html?preview=<id>`): the teacher can try and check it, nothing is saved or handed in.

### 10 Review (`screens/TeacherReview.html` is only a picture)
![Review](img/TeacherReview.png)
Also the real ArmCtrl. The handed-in program is loaded and can be run. Points start with the automatic result, and the teacher can change them. **Grade** goes from 1 to 5 or stays empty, and it is not there at all when the class works without grades. **Ask for changes** sends it back.

### 11 Settings (`screens/TeacherSettings.html`)
![Settings](img/TeacherSettings.png)
- **Add students:** class code, invite link, or a list of school e-mails. An address on the list gets an invitation at the next sign-in, and the person accepts it with one click. Nobody can be pulled into a class.
- Archive or delete a class.
- **Students see:** points, grades, tests, photos. A teacher without grades turns them off, and they disappear everywhere, on the profile too.
- **Other classrooms:** see `INTEGRATIONS.md`. Show only those that work.

### 12 Teacher profile (`screens/TeacherProfile.html`)
![Teacher profile](img/TeacherProfile.png)
Opened with the name at the top right: photo, language, ways to sign in, sign out. **Licence** shows the last day and the places, with **Order licences**.

### 12a A given task (`#/t/task/<id>`)
Opened from the list on Home. Name, text, last day and attempts can be changed any time. Points only until somebody has handed in, the minutes of a test only until somebody has started. The teacher's own words count for both languages. An empty field for points stays empty.

### 12b School (`#/t/school`), only for the school admin
The first teacher of a school is its **school admin**. This person adds teachers by e-mail (only addresses of the school, as many as the licence has), removes them, chooses who teaches which class (several teachers in one class), and deletes accounts that should not be there. A deleted address can't come back before **Allow again**. When a teacher is removed, the classes go on with another teacher of the school. **Make school admin** gives the role to a colleague who has signed in, after a question; the person who had it stays a teacher and the page School closes for them.

## Administrator

Only for David (`ADMIN_EMAIL`), on an own address: https://robodisce-admin.armctrl.workers.dev (on this computer `admin.html`). The public website does not contain or link it. After the sign-in it asks for a code from an app on the phone, again after 12 hours. After 15 minutes without a touch the page signs out.

- **Dashboard** (`#/a/home`): schools, students, teachers, classes, programs of the last 30 days, money paid this year and not paid. Requests with **Approve** and **Decline**. "Needs attention": licences that end within 30 days or have ended, full schools, unpaid licences, schools without a teacher.
- **Licences** (`#/a/licences`): all schools with search and filter, **New school**, **Download list** (for Excel).
- **One school** (`#/a/school/<id>`): addresses; licences with places for students and teachers, days, price, day of payment, invoice number and files (PDF, JPG, PNG up to 3 MB); **Renew** makes the next year; **Write a reminder** opens a finished e-mail (the server also sends one by itself 30 and 7 days before the end); teachers, and who is the school admin; accounts without a class.
- **History** (`#/a/history`): who changed what, when, from what to what.

How a licence works: `PROVIDERS.md`. The first picture was `screens/AdminLicences.html`; David asked for the dashboard on 2026-12-28.

**Next to the logo** a small label says who is signed in: Student (pink), Teacher (blue), School admin (green), Administrator (black).

## Tests
A test is a task with a time limit, one attempt and no Check button. The server starts and stops the time. It is not an exam with supervision: nobody sees what else is open on the computer. Say this to teachers.

## Texts for errors

| Case | Text |
|---|---|
| Wrong class code | There is no class with this code. Ask your teacher. |
| Address of no school | Your school does not use RoboDisce yet. Use your school e-mail or ask your teacher. |
| Class of another school | This class is from another school. Use your e-mail address of that school. |
| Account removed by the school | Your school removed this account. Ask your teacher. |
| No free place | All places of your school are taken. Ask your teacher. |
| Wrong e-mail code | This code is wrong or too old. Send a new one. |
| No attempts left | You have used all 3 attempts. Ask your teacher. |
| Due date over | Time is over. Your program is saved, but it can't be handed in. |
| No connection | No connection. Your program is saved in this browser. |
| No tasks | No tasks yet. |

## Not in the first version
Several courses per class, chat, video, groups, supervised exams, parents, payments by card, a phone app, moving dashboard blocks by dragging.
