import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingEventId, BOOKING_MARKER, GoogleError } from '../src/google.mjs';
import { lineAction } from '../src/line.mjs';
import { DAY, HOUR, iso, MEETING_LENGTH, MINUTE } from '../src/time.mjs';
import { event, fixture, friday, ids, monday, profile, sampleEvents, wednesday } from './helper.mjs';

function regularMeetings() {
  const meetings = sampleEvents().slice(0, 2);
  for (const meeting of meetings) meeting.end.dateTime = iso(Date.parse(meeting.start.dateTime) + MEETING_LENGTH);
  return meetings;
}

async function scan(app) {
  await app.conflicts.requestScan();
  await app.conflicts.run();
}

async function openBooking(context, person, conflictId) {
  const { app, action } = context;
  const { bookingUser: request } = await app.onLine(action(conflictId ? 'rebook' : 'book', person, { conflictId }));
  return app.bookings.offer(request.userId, request.key, request.timestamp, request.conflictId);
}

async function confirmBooking(context, person) {
  const { app, action, sqlite } = context;
  const booking = sqlite.prepare("SELECT id,options FROM bookings WHERE state='offered' AND user_id=?").get(ids[person]);
  const selection = { caseId: booking.id, index: 0 };
  const choice = await app.onLine(action('book-choice', person, selection));
  const confirmation = await app.onLine(action('book-confirm', person, selection));
  assert.equal(confirmation.bookingId, booking.id);
  return { id: booking.id, slot: JSON.parse(booking.options)[0], choice };
}

test('adding, moving and deleting a busy event updates each affected student and deduplicates repeated scans', async () => {
  const context = await fixture({ events: regularMeetings(), enable: false });
  const { app, action, events, sent, updates, creations, sqlite, setNow } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  assert.equal((await app.conflicts.status()).cases.length, 0);

  const admin = event('administrative', wednesday + 5 * MINUTE, friday + 10 * MINUTE);
  events.push(admin);
  setNow(friday - 3 * DAY);
  await Promise.all([scan(app), scan(app), scan(app)]);
  await app.drain(10);
  const open = await app.conflicts.status();
  assert.deepEqual(open.cases.map(row => row.state), ['pending', 'pending']);
  assert.ok(open.cases.every(row => row.series_id));
  assert.match((await app.onLine(action('conflict-status', 'teacher'))).reply, /等候學生重新預約.*已推播/);
  assert.deepEqual(await app.onLine(action('conflict-status', 'lin')), {});
  assert.deepEqual(sent.map(notice => notice.to).sort(), [ids.lin, ids.pan]);
  for (const notice of sent) {
    const action = notice.message.template.actions[0];
    const result = lineAction({
      type: 'postback', postback: { data: action.data }, mode: 'active', timestamp: monday,
      webhookEventId: 'calendar-confirmation', source: { type: 'user', userId: notice.to },
    });
    assert.equal(result.type, 'rebook');
    assert.ok(open.cases.some(row => row.id === result.conflictId));
  }

  admin.start.dateTime = iso(friday + 5 * MINUTE);
  await scan(app);
  await app.drain(10);
  assert.equal(sqlite.prepare("SELECT state FROM meeting_conflicts WHERE participant_key='lin'").get().state, 'cleared');
  assert.equal(sqlite.prepare("SELECT state FROM meeting_conflicts WHERE participant_key='pan'").get().state, 'pending');
  assert.match(sent.at(-1).message.text, /恢復原訂/);

  events.splice(events.indexOf(admin), 1);
  await Promise.all([scan(app), scan(app)]);
  await app.drain(10);
  const cleared = await app.conflicts.status();
  assert.ok(cleared.cases.every(row => row.state === 'cleared'));
  assert.equal(cleared.notifications.filter(row => row.kind === 'conflict_notice').length, 2);
  assert.equal(cleared.notifications.filter(row => row.kind === 'conflict_cleared').length, 2);
  assert.equal(updates.length + creations.length, 0);
});

test('a distant conflict is recorded early and sends one actionable reminder seven days before, even after a legacy push', async () => {
  const [meeting] = regularMeetings();
  const original = wednesday + 21 * DAY;
  meeting.start.dateTime = iso(original);
  meeting.end.dateTime = iso(original + MEETING_LENGTH);
  const context = await fixture({ events: [meeting, event('busy', original, original + MEETING_LENGTH)], enable: false });
  const { app, sent, setNow, sqlite } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  const [conflict] = (await app.conflicts.status()).cases;
  assert.equal(conflict.state, 'pending');
  assert.match((await openBooking(context, 'lin', conflict.id)).text, /屆時請再點/);
  await app.drain();
  assert.deepEqual(sent, []);
  const legacy = app.push('conflict_notice', conflict.id, 'lin', { type: 'text', text: '舊版通知' }, original);
  await app.store.push({ ...legacy, conflictId: conflict.id }, monday).all();
  sqlite.prepare("UPDATE outbox SET state='sent' WHERE id=?").run(legacy.id);

  setNow(original - 7 * DAY - 1);
  await scan(app);
  await app.drain();
  assert.deepEqual(sent, []);
  setNow(original - 7 * DAY);
  await scan(app);
  await app.drain();
  await scan(app);
  await app.drain();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.template.actions[0].data, 'rma:rebook:' + conflict.id);
  const fresh = await openBooking(context, 'lin', conflict.id);
  assert.ok(fresh.template.actions.some(button => button.data.startsWith('rma:book-choice:')));
});

test('no open rebooking slots alert the teacher, and later availability makes the student reminder actionable', async () => {
  const [meeting] = regularMeetings();
  const block = event('blocked-window', monday, monday + 16 * DAY);
  const context = await fixture({ events: [meeting, block], enable: false });
  const { app, events, sent } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  await app.drain(10);
  assert.deepEqual(sent.map(item => item.to), [ids.teacher]);
  assert.equal((await app.conflicts.status()).cases[0].reason, 'no_available_slots');
  block.end.dateTime = iso(wednesday + MEETING_LENGTH);
  await scan(app);
  await app.drain(10);
  assert.ok(events.includes(meeting));
  assert.deepEqual(sent.map(item => item.to), [ids.teacher, ids.lin]);
  assert.equal(sent[1].message.template.actions[0].label, '重新預約');
});

test('confirmed rebooking moves the original recurring instance and LINE booking without creating replacements', async () => {
  const context = await fixture({ events: regularMeetings(), enable: false });
  const { app, events, updates, creations, google, setNow, sqlite } = context;
  await openBooking(context, 'pan');
  const created = await confirmBooking(context, 'pan');
  await app.bookings.applyOne(created.id);
  const bookingEvent = bookingEventId(created.id);
  events.push(event('administrative-tuesday', created.slot.start, created.slot.end));
  events.push(event('administrative-wednesday', wednesday, wednesday + MEETING_LENGTH));
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  const cases = (await app.conflicts.status()).cases;
  const regular = cases.find(row => row.participant_key === 'lin');
  const extra = cases.find(row => row.participant_key === 'pan');
  assert.equal(regular.event_id, 'lin-this-week');
  assert.equal(extra.booking_id, created.id);
  assert.equal(extra.event_id, bookingEvent);
  assert.match((await openBooking(context, 'lin', extra.id)).text, /無法辦理/);

  await app.drain(10);
  assert.match((await openBooking(context, 'lin')).template.text, /原訂 .* 的晤談待改期/);
  assert.equal(sqlite.prepare("SELECT reschedule_id FROM bookings WHERE state='offered'").get().reschedule_id, regular.id);
  const movedRegular = await confirmBooking(context, 'lin');
  assert.equal(movedRegular.choice.reply.template.actions[0].label, '確認改期');
  await Promise.all([app.bookings.applyOne(movedRegular.id), app.bookings.applyOne(movedRegular.id)]);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].eventId, regular.event_id);
  assert.equal(events.find(item => item.id === regular.event_id).recurringEventId, regular.series_id);

  const moveBooking = google.moveBooking;
  google.moveBooking = async function (...args) {
    await moveBooking.apply(this, args);
    throw new GoogleError('patch');
  };
  await openBooking(context, 'pan', extra.id);
  const movedExtra = await confirmBooking(context, 'pan');
  await app.bookings.applyOne(movedExtra.id);
  await scan(app);
  assert.equal(sqlite.prepare('SELECT state FROM meeting_conflicts WHERE id=?').get(extra.id).state, 'pending');
  setNow(monday + 2 * MINUTE);
  await app.bookings.applyOne(movedExtra.id);
  await scan(app);

  assert.equal(updates.length, 2);
  assert.equal(updates[1].eventId, bookingEvent);
  assert.equal(creations.length, 1);
  const oldBooking = sqlite.prepare('SELECT target_start,target_end,state FROM bookings WHERE id=?').get(created.id);
  assert.deepEqual({ ...oldBooking }, { target_start: movedExtra.slot.start, target_end: movedExtra.slot.end, state: 'booked' });
  assert.equal(events.find(item => item.id === bookingEvent).extendedProperties.private[BOOKING_MARKER], created.id);
  assert.ok((await app.conflicts.status()).cases.every(row => row.state === 'resolved'));
});

test('a normal booking card issued before the conflict notice replaces the original once the notice is sent', async () => {
  const [meeting] = regularMeetings();
  const context = await fixture({ events: [meeting, event('busy', wednesday, wednesday + MEETING_LENGTH)], enable: false });
  const { app, action, sqlite, updates, creations } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  const [conflict] = (await app.conflicts.status()).cases;
  await openBooking(context, 'lin');
  const offer = sqlite.prepare("SELECT id,reschedule_id,options FROM bookings WHERE state='offered'").get();
  assert.equal(offer.reschedule_id, null);
  const selection = { caseId: offer.id, index: 0 };
  assert.equal((await app.onLine(action('book-choice', 'lin', selection))).reply.template.actions[0].label, '確認預約');

  await app.drain();
  const confirmations = await Promise.all([
    app.onLine(action('book-confirm', 'lin', selection)),
    app.onLine(action('book-confirm', 'lin', selection)),
  ]);
  assert.equal(confirmations.filter(item => item.bookingId === offer.id).length, 1);
  assert.match(confirmations.find(item => item.bookingId).reply, /改期確認/);
  await app.bookings.applyOne(offer.id);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].eventId, meeting.id);
  assert.deepEqual(updates[0].slot, JSON.parse(offer.options)[selection.index]);
  assert.deepEqual(creations, []);
  assert.equal((await app.conflicts.status()).cases.find(item => item.id === conflict.id).state, 'resolved');
});

test('a deployment with no fixed meetings can register, book and reschedule a LINE appointment', async () => {
  const context = await fixture({ events: [], bound: ['teacher'], enable: false, meetingProfile: { ...profile, students: [] } });
  const { app, action, events, friends, sent, updates, creations } = context;
  assert.deepEqual(app.config.keys, ['teacher']);
  friends.add(ids.stranger);
  await app.onLine(action('registration-submit', 'stranger', { name: '測試學生' }));
  await openBooking(context, 'stranger');
  const booked = await confirmBooking(context, 'stranger');
  await app.bookings.applyOne(booked.id);
  events.push(event('busy', booked.slot.start, booked.slot.end));

  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  await app.drain(10);
  assert.ok(sent.some(message => message.to === ids.stranger && message.message.template?.actions[0].label === '重新預約'));
  assert.match((await openBooking(context, 'stranger')).template.text, /待改期/);
  const replacement = await confirmBooking(context, 'stranger');
  await app.bookings.applyOne(replacement.id);
  assert.equal(creations.length, 1);
  assert.equal(updates[0].eventId, bookingEventId(booked.id));
  assert.equal((await app.conflicts.status()).cases[0].state, 'resolved');
});

test('birthdays, transparent tasks and unconfirmed events are excluded, while peer overlap goes to the teacher', async () => {
  const regular = regularMeetings();
  const context = await fixture({ events: [...regular,
    event('birthday', wednesday, wednesday + HOUR, { eventType: 'birthday' }),
    event('transparent-task', wednesday, wednesday + HOUR, { transparency: 'transparent' }),
    event('tentative', wednesday, wednesday + HOUR, { status: 'tentative' }),
    event('unanswered', friday, friday + HOUR, { attendees: [{ self: true, responseStatus: 'needsAction' }] }),
  ], enable: false });
  const { app, updates, sent } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  assert.equal((await app.conflicts.status()).cases.length, 0);
  regular[1].start.dateTime = iso(wednesday);
  regular[1].end.dateTime = iso(wednesday + MEETING_LENGTH);
  await app.scheduled(monday + 5 * MINUTE);
  await app.drain(10);
  await scan(app);
  await app.drain(10);
  const status = await app.conflicts.status();
  assert.equal(status.cases.length, 2);
  assert.ok(status.cases.every(row => row.state === 'review' && row.reason === 'meeting_overlap'));
  assert.equal(status.notifications.filter(row => row.recipient === 'teacher').length, 2);
  assert.match(sent.find(notice => notice.to === ids.teacher).message.text, /與另一場學生晤談重疊/);
  const lin = status.cases.find(row => row.participant_key === 'lin');
  assert.match((await openBooking(context, 'lin', lin.id)).text, /無法辦理/);
  assert.equal(updates.length, 0);
});

test('a late conflict on a new slot is caught before the original Calendar event is patched', async () => {
  const context = await fixture({
    events: [...regularMeetings(), event('admin', wednesday, wednesday + MEETING_LENGTH)], enable: false,
  });
  const { app, events, sqlite, updates } = context;
  await app.conflicts.setEnabled(true);
  await app.conflicts.run();
  const [conflict] = (await app.conflicts.status()).cases;
  await openBooking(context, 'lin', conflict.id);
  const job = await confirmBooking(context, 'lin');
  events.push(event('late-busy', job.slot.start, job.slot.end));
  await app.bookings.applyOne(job.id);
  assert.deepEqual({ ...sqlite.prepare('SELECT state,reason FROM bookings WHERE id=?').get(job.id) },
    { state: 'review', reason: 'chosen_busy' });
  assert.equal(sqlite.prepare('SELECT state FROM meeting_conflicts').get().state, 'pending');
  assert.equal(updates.length, 0);
});

test('Calendar channel accepts its initial sync and only queues authenticated unique change messages', async () => {
  const callback = 'https://worker.example.com/google/calendar/webhook';
  const { app, google, events } = await fixture({ events: regularMeetings(), calendarCallback: callback, enable: false });
  let watchCalls = 0;
  let headers;
  google.watch = async (calendarId, id, token, address) => {
    assert.equal(calendarId, 'test@example.com');
    assert.equal(address, callback);
    watchCalls++;
    headers = new Headers({
      'x-goog-channel-id': id, 'x-goog-channel-token': token, 'x-goog-resource-id': 'fixture-resource',
      'x-goog-resource-state': 'sync', 'x-goog-message-number': '1',
    });
    assert.deepEqual(await app.calendarWatch.receive(headers), { scan: false });
    return { id, resourceId: 'fixture-resource', expiration: String(monday + 7 * DAY) };
  };
  await app.conflicts.setEnabled(true);
  await Promise.all([app.calendarWatch.renew(), app.calendarWatch.renew()]);
  assert.equal(watchCalls, 1);
  assert.equal((await app.conflicts.status()).watch.sync_at, monday);
  await app.conflicts.run();
  events.push(event('admin-after-watch', wednesday, wednesday + MEETING_LENGTH));
  headers.set('x-goog-resource-state', 'exists');
  headers.set('x-goog-message-number', '7');
  const forged = new Headers(headers);
  forged.set('x-goog-channel-token', 'a'.repeat(43));
  assert.equal(await app.calendarWatch.receive(forged), null);
  const signals = await Promise.all([app.calendarWatch.receive(headers), app.calendarWatch.receive(headers)]);
  assert.equal(signals.filter(signal => signal?.scan).length, 1);
  await app.conflicts.run();
  const status = await app.conflicts.status();
  assert.equal(status.watch.last_signal_at, monday);
  assert.equal(status.cases.length, 1);
  assert.equal(status.notifications.filter(row => row.kind === 'conflict_notice').length, 1);
});
