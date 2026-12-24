# Contacts Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Contacts.

- **One set of rules for what is written** lives in `ios/ContactText.swift` and
  `android/ContactText.kt`: a birthday is an existing day, a blank text clears a
  field, and a phone, email, or address without a value is left out. They run
  before the permission is looked at. Change both together.
- **Labels** are English words, never the device's language. The tables are in
  `ios/ContactFields.swift` and `android/ContactLabels.kt`. A system label
  without a word there loses its `_$!<...>!$_` on iOS; it is written back as the
  user's own label.
- **`note` is never read** on iOS: without Apple's entitlement a fetch that
  names it fails as a whole.
- **A name is a name or a company.** Android shows a phone number or an email
  for a contact without either; `DISPLAY_NAME_SOURCE` tells, and `name` is then
  empty, as on iOS.
- **Android `list` runs two queries** however many contacts there are:
  `Contacts` for order, names, and pages, then `Data` for all fields, grouped by
  contact. Names are compared in memory on both platforms, because SQLite
  ignores case only for ASCII and `CNContact`'s name predicate matches the
  starts of words only.
- **Android IDs are `Contacts._ID`.** It is never reused, but joining two
  contacts drops one of them. The lookup key follows a join and changes with the
  name of a contact that has no account, so an ID would change after `update`.
  Android 17's picker may share no number; the ID is then the lookup key, which
  every member looks up.
- **Android writes one batch** per call, which the provider applies as a whole.
  Only its first operation allows a yield, before anything is written.
- **The account of a new contact on Android** is named by the module: from
  `DefaultAccount.getDefaultAccountForNewContacts` on Android 16, and from
  `Settings.getDefaultAccount` on 13 to 15. Without a name the provider takes
  the user's default only on Android 16; before it the contact goes to the local
  account, which stays on the device. Android 12 and older have no public API
  for the default, so the local account is what they get, as does a user who
  chose none.
- **`update` writes the difference of a list.** An entry that shows the same
  stays: its row or `CNLabeledValue` also holds a default flag, a system label,
  or parts of an address the module does not show. On Android an entry that stays
  comes before a new one, whatever the order passed.
- **A contact on Android can have several rows of one kind**: one in each account
  it is joined from, and several jobs in one account. `update` writes a name or a
  job into the first row with a text of each account, which is the one `list`
  shows, and clears a field in all of them.
- **Android `pick`** has three ways. Android 17 and later:
  `ContactsPickerSessionContract.ACTION_PICK_CONTACTS`, whose session URI takes
  no selection. Before it, `ACTION_PICK` grants the one row the user chose: with
  the permission the list shows contacts, which are then read; without it the
  list shows phone numbers, since a granted contact row holds no phones.
- **Android `showNew`** relies on the contacts app: the documented extra
  `finishActivityOnSaveCompleted` makes it return `RESULT_OK` after a save.
  Only an activity result tells whether the user saved. An app in its own task
  answers "cancelled" at once, and waiting for the user, as Composer does, would
  not tell more, so that stays a documented limit.
  Names go in `Insert.NAME`, because AOSP's app ignores a structured name in
  `Insert.DATA`.
- **iOS screens answer however they go.** The screen owns its delegate and the
  delegate its `Answer`, which replies when it is let go, so a screen the app
  dismisses from code settles too. The picker closes itself after it calls its
  delegate, so the answer waits until it is gone; before that a next screen would
  be `busy`.
- **`showAccessPickerIOS`** shows `contactAccessPicker`, which exists for SwiftUI
  only, from a clear screen that goes away with it. Apple calls its completion
  with no IDs when the access is not `limited`; the module then shows nothing. The
  completion comes on a background thread, so it moves to the main one.
- **`changed`** starts at the first look that finds the contacts readable, in
  any member, and joins what comes within 300 ms.
- **Verify:** type-check Swift for iOS 15.1 and 27.0, compile Kotlin against
  android.jar, then the module's conformance suite on a device. Cases that write
  need `contacts` and use names that start with `Zqcrosstive`; a case that
  failed half way leaves its contact behind, so delete it before the next run.
