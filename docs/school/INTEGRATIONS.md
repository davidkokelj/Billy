# Arnes Učilnice, Google Classroom, Microsoft Teams

RoboDisce does not replace the school's classroom. A task must appear there with one click.

| | Step 1: link | Step 2: points go back |
|---|---|---|
| Arnes Učilnice (Moodle) | Paste the link as a URL activity | LTI 1.3 |
| Google Classroom | Share button | CourseWork API, or an add-on |
| Microsoft Teams | Share button | Graph assignments API |

Step 1 works everywhere and needs no permission of a school. Build it first.

## Step 1: one link for all
`https://<domain>/t/<short_code>` opens the task. Not signed in: sign in, then the task. Not in the class: field for the class code.

**Moodle:** Add an activity > URL > paste the link > open in a new window.

**Google Classroom:** open in a new window, no Google script needed:
```
https://classroom.google.com/share?url=<link>&title=<title>&itemtype=assignment
```
Google documents the plain address with `url`. Test `title` and `itemtype` there; they are documented for the button.

**Teams:** Microsoft's button lets a teacher choose "Create an assignment". It needs a script of Microsoft on the page:
```html
<script async defer src="https://teams.microsoft.com/share/launcher.js"></script>
<div class="teams-share-button" data-href="<link>"></div>
```
Load it only on the page "Settings", after a click, on a page with its own CSP. It must never run in the simulator.

The share windows create a link. They send no points back.

## Step 2a: Moodle with LTI 1.3 (Arnes Učilnice)
LTI is the standard way to connect a tool to Moodle. The student clicks in Moodle and is in the task, without a second sign-in. Points go to the Moodle gradebook.

**Ask first:** Arnes runs the Moodle servers. Ask Arnes whether a teacher or school administrator may add an LTI 1.3 tool there. Moodle itself allows tools for a whole site and for single courses, depending on the rights.

Service `server/lti/`, use a maintained LTI 1.3 library and do not write the token checks yourself.

| Address | Purpose |
|---|---|
| `GET /lti/register` | Dynamic registration: the administrator pastes one address into Moodle |
| `GET, POST /lti/login` | Start of the sign-in (OpenID Connect), stores `state` and `nonce` |
| `POST /lti/launch` | Checks the signed message, signs the person in, opens the task |
| `POST /lti/deep-link` | Teacher chooses a task inside Moodle |
| `GET /lti/jwks` | Our public keys |

Check in every launch: signature with Moodle's keys, `iss`, `aud`, `exp`, `nonce` (used once), `deployment_id`, and that it is registered in `lti_platforms`.

Addresses of a Moodle site for a registration by hand:
```
Platform ID   https://<moodle>
Sign-in       https://<moodle>/mod/lti/auth.php
Token         https://<moodle>/mod/lti/token.php
Keys          https://<moodle>/mod/lti/certs.php
```

- **Classes fill themselves:** the launch contains the Moodle course (`context.id`), the role and the person. Connect one Moodle course with one class. The service Names and Roles returns the whole list of members.
- **People:** (`platform`, `sub`) is the identity. Create a student account at the first launch and add it to the class of the assignment. The LTI role "Instructor" gives teacher rights only for this link.
- **Points:** when a teacher returns points, send a score (Assignment and Grade Services) with `activityProgress: Completed` and `gradingProgress: FullyGraded`. Keep a queue and try again if Moodle doesn't answer.
- **Window:** open in a new window. Inside a frame, browsers block our cookies and the 3D view is too small.

**Instructions for the teacher** (show them on the page "Connect Moodle"):
1. In your course choose **More > LTI External tools > Add tool**. If it is missing, ask the administrator of your Učilnice.
2. Paste the registration address and confirm.
3. Add an activity, choose **RoboDisce**, then **Select content** and pick the task.

Test with an own Moodle in Docker before touching a school's Moodle. Menu names differ between versions.

## Step 2b: Google Classroom
- **CourseWork API:** RoboDisce creates the assignment and sets points. An app can change only assignments that the same Google project created, so assignments from the share button stay without points. The scopes are sensitive, and Google reviews the app.
- **Add-on:** the task opens inside Classroom. Only for teachers with the "Teaching and Learning" or "Education Plus" licence, and it needs a listing in the Google Marketplace. Later, if schools ask.

## Step 2c: Microsoft Teams
- Microsoft Graph, `education/classes/{id}/assignments`: create an assignment with a link, read hand-ins, set points and message.
- The IT administrator of the school has to agree once.
- Test in a Microsoft education test tenant.

## Order
1. Link, copy button, Google and Teams share windows
2. Moodle with sign-in (launch)
3. Moodle points
4. Google CourseWork or Teams Graph, whichever the pilot school uses

## References
- Moodle, LTI external tools: https://docs.moodle.org/en/LTI_External_tools
- LTI 1.3 and Advantage: https://www.imsglobal.org/spec/lti/v1p3
- Arnes Učilnice: https://ucilnice.arnes.si
- Google share button: https://developers.google.com/workspace/classroom/guides/sharebutton
- Google add-ons: https://developers.google.com/workspace/classroom/add-ons
- Google Classroom FAQ: https://developers.google.com/classroom/faq
- Share to Teams: https://learn.microsoft.com/microsoftteams/platform/concepts/build-and-test/share-to-teams-from-web-apps
- Teams assignments: https://learn.microsoft.com/graph/education-concept-overview
- GitHub Pages limits: https://docs.github.com/pages/getting-started-with-github-pages/github-pages-limits
- Moodle, names and roles: https://www.imsglobal.org/spec/lti-nrps/v2p0
