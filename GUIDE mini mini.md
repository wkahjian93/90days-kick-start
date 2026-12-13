# mini mini: meeting minutes in REDEFINE Meeting App

**What it does:** one person records the meeting on their phone. mini mini turns the talk (华语, English, Malay) into short minutes: key points, decisions, each person's tasks, homework and leader comments, anything said after "mini mini", and the next meeting date. You check it, then each agent gets their own tasks in their own app.

## Before the meeting
- Open the app → **🎙 Meetings · mini mini → Open → 🎙 Record a meeting**.
- Type the meeting name, tick who is in the meeting, and add guests by name.
- Tell everyone you are recording and tick **"Everyone here knows…"**. Recording cannot start without this tick.
- **Only one person records each meeting.** If someone is already recording, the app shows who it is. Same meeting? Don't record; you'll get the minutes anyway.

## During the meeting
- Put the phone in the middle of the table and **keep the screen on, with the app open**. If the screen locks, most Android phones keep recording. An iPhone stops its microphone while locked: unlock it and recording carries on by itself, but the locked time is not recorded.
- After the phone was locked or the app was away, the recording screen tells you what happened: **✅ Recording carried on** or **⚠️ … not recorded**.
- **Long meeting, or you want to lock the phone?** See "Long meetings" below.
- Say **"mini mini, …"** when something must be noted, for example *"mini mini，记下来：Yi Ting 星期五前交 10 个 prospect"*. You can also tap **📌 Mark this**.
- Say the next meeting date out loud, for example *"下次开会下个星期一晚上八点"*. mini mini picks it up.
- Recording can run up to 4 hours. Every 5 minutes, the part recorded so far is sent to the server.
  - If the internet drops, the parts wait on the phone and send themselves later.
  - If the app closes, it asks to carry on when you open it again.

## Long meetings (1 to 4 hours), or a phone you want to lock
An iPhone lets a web app like this one record **only while the screen is on**. This is Apple's rule; the app cannot change it. So pick one of these:

| Phone | Best way for a long meeting |
| --- | --- |
| **iPhone** | Record with **Voice Memos** (it keeps recording while locked, for hours). After the meeting, upload it into the app (steps below). |
| **iPhone, recording inside the app** | Plug in the charger and leave the app on screen; it keeps the screen on by itself. Nobody presses the side button. To make the side button unable to lock the phone, use **Guided Access** (Settings → Accessibility → Guided Access, then switch the Side Button off in its options). Not tested with this app yet. |
| **Android** | Record inside the app. Most Android phones keep recording with the screen off; check the ✅ or ⚠️ line on the recording screen the first time. |

**Voice Memos → the app (iPhone):**
1. Before the meeting: open **Voice Memos**, tap the red button, lock the phone if you like.
2. After the meeting: stop, tap the recording → **…** (or **Share**) → **Save to Files**.
3. In the app: **Meetings → ⬆ Upload a recording**, choose the file. The app shows its length, for example *⏱ 2:15:40 · 68 MB · sent in about 28 parts*.
4. Type the meeting name, tick who was there, tick the boxes, tap **Upload and write minutes**.
5. Stay in the app on Wi-Fi until it says **✅ The recording is saved**. After that you can leave; the minutes are written on the server.

Good to know:
- A Voice Memos recording is about 30 MB per hour. The app cuts it into 5-minute parts on the phone without changing the sound, so a 3-hour recording works on a phone.
- The team has a daily limit of AI minutes (shown on the Meetings screen). A 3-hour meeting uses 180 of them. If a recording is longer than what is left today, the app warns you before sending: upload it the next day, or the GM raises the limit.
- Up to 4 hours per recording. Longer than that: stop and start a new recording at a break.

## After the meeting
1. Tap **■ Stop**. mini mini has already turned most of the meeting into text while you were recording, so the minutes are usually ready about a minute after Stop, however long the meeting was. (An uploaded recording takes about 1 to 2 minutes for each hour, after it has been sent.) When the screen says the recording is saved, you can close the app.
2. When the meeting shows **👀 Ready to check**, the GM or the person who recorded opens it:
   - Fix anything wrong. mini mini lists what it was **not sure about** at the top.
   - Under **Each person**, use **Send to** to choose which agent each name is. If you leave a name unmatched, nothing is sent for it.
   - Leader comments stay private unless you tick **"Let this agent see the comments"**.
   - Check the **Next meeting** date. If it's ticked, it goes into REDEFINE Calendar for everyone in the meeting who has connected their calendar.
3. Tap **✅ Approve and send**. The app shows exactly who gets what before anything is sent.

## What agents see
- In **Meetings**: the summary of meetings they were in, plus **only their own** tasks and homework, and any comments you chose to share.
- They tick tasks when they're done. You see each person's progress, e.g. *2/3 done*, on the meeting page.
- If something was wrong, tap **✏️ Edit and send again**. Tasks already ticked stay ticked.

## Privacy and data
- Audio is **deleted 30 days after approval**. The text minutes are kept.
- Recordings and minutes are stored in your private Google Drive and Sheet, the same place as the homework files.
- Only the GM and the person who recorded can see the full transcript. **Delete this meeting…** removes everything: audio, transcript, minutes and tasks.
- The speech-to-text and summary are done by OpenAI using your OpenAI key, which is stored on the Google server and never in the app.

## Cost (approximate)
- Speech to text: about **US$0.27 per hour** recorded (gpt-transcribe, US$0.0045 a minute).
- Summary: a 7-minute test used about 2,800 tokens of gpt-6.2-sol. To see the real cost, check your OpenAI usage page after the first full meeting.

## Good to know
- Accuracy is best with one person speaking at a time and the phone close to the speakers.
- mini mini can't tell voices apart. It works out who should do what from what is said, e.g. "Yi Ting, you…", so **say names when giving tasks**.
