import { Link, useTitle } from '../router';
import { Page, REPO } from '../ui';

export function Limits() {
  useTitle('What it does not do');
  return (
    <Page narrow>
      <h1>What CollabCode does not do</h1>
      <p className="lead">It is a tool for one small program and the people looking at it. These are its limits today.</p>
      <h2>Running code</h2>
      <ul>
        <li>JavaScript, TypeScript and Python only. TypeScript's types are removed before the run, not checked. Python is version 3.14 with its standard library, and no pip packages.</li>
        <li>One file. JavaScript cannot use import.</li>
        <li>No internet, files, keyboard input or web page. Code can calculate and print.</li>
        <li>A run stops after 5 seconds, 5,000 steps or about 1 MB of recording, whichever comes first.</li>
        <li>Values are shown up to 200 characters, and lists up to 50 items. Your own Python objects are shown by their fields, because running their __repr__ could change the run.</li>
        <li>JavaScript runs in strict mode, so a variable needs let, const or var.</li>
        <li>One very long calculation without any steps in between is stopped, and its recording is lost.</li>
      </ul>
      <h2>Working together</h2>
      <ul>
        <li>A room holds up to 40 people, 25 of them with a watch link, 500 notes and the last 20 runs.</li>
        <li>One person can store about 12 MB of rooms and 5 MB of replays a day. Runs are packed first, so that is a lot of debugging. On a busy day it is less.</li>
        <li>There is no voice, video or chat. Most people keep a call open next to it.</li>
        <li>Anyone with the edit link can edit. You can reset a link, but not remove one person.</li>
        <li>There is no history of the code apart from what each run recorded.</li>
      </ul>
      <h2>Finding bugs</h2>
      <ul>
        <li>The built-in checks know eleven patterns. If they find nothing, the program can still be wrong.</li>
        <li>Claude can be mistaken. It sees recorded steps, and it never changes code by itself.</li>
        <li>Asking Claude inside a room needs your own Anthropic API key, and Anthropic charges you for it. Everything else is free.</li>
      </ul>
    </Page>
  );
}

export function Privacy() {
  useTitle('Privacy');
  return (
    <Page narrow>
      <h1>Privacy</h1>
      <p className="lead">We keep what a room needs to work. There are no ads, no trackers and no analytics.</p>
      <h2>Your code</h2>
      <p>Code runs in your own browser, in a sandbox without network access. The code, its recorded runs, notes and suggested changes are stored with the room on Cloudflare, so that other people in the room can see them. Anyone with a room link can read that room, so do not put passwords or customer data in it.</p>
      <h2>When things are deleted</h2>
      <ul>
        <li>A room and its replays go when its owner deletes it, or when nobody has opened it for 90 days.</li>
        <li>A replay is a public page for anyone who has its address. Deleting the room deletes it.</li>
        <li>Deleting your account removes your name and room list straight away.</li>
      </ul>
      <h2>In your browser</h2>
      <p>We store your display name and the rooms you opened in this browser. If you sign in, one cookie keeps you signed in for 60 days.</p>
      <h2>Your address</h2>
      <p>Cloudflare handles every request and sees your IP address. We use it to slow down floods of requests. To count new rooms and replays per day we store a scrambled form of it, which is deleted within two days.</p>
      <h2>Asking Claude</h2>
      <p>If you enter your own Anthropic API key, your browser sends your question, the code and the steps around it straight to Anthropic, under your own agreement with them. The key stays in the open page. It is never sent to CollabCode or saved, and it is gone when you reload. The answer becomes a note that the room can see.</p>
      <p>Everything here can be checked in <a href={REPO}>the source code</a>. Questions and problems are welcome <a href={`${REPO}/issues`}>as an issue there</a>.</p>
    </Page>
  );
}

export function NotFound() {
  useTitle('Page not found');
  return (
    <Page narrow>
      <h1>There is no page here</h1>
      <p>The address may have a typo in it. If someone sent you a room link, check that you copied all of it, including the part after #.</p>
      <Link href="/" className="button">Go to the home page</Link>
    </Page>
  );
}
