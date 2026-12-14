# Changelog

All notable changes to RentFlow are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added - One session per person and sign-out after inactivity for staff (2026-12-14)

- **One session per person.** When a member of staff signs in, they are signed out on any other device or browser. The other device's next step takes it to sign-in with "You signed in on another device", and a `SESSIONS_REPLACED` security event is recorded. Customers on a public booking site and platform administrators are not affected.
- **Sign out after inactivity.** Staff who stop using RentFlow are asked "Are you still there?" with a countdown (a minute before, or half the time-out when that is shorter), then signed out and told why on the sign-in page. Every tab counts: using one keeps the others signed in. The server enforces the same rule on every request, so a tab left open cannot be used once the time is up; only typing, clicking, scrolling and touching count, not data loading in the background.
- Both are set per business in **Settings → Sign-in**: one session per person on or off, and a time-out from 30 seconds to 8 hours, or never. New and existing businesses start with one session per person and 15 minutes. Changing the rules ends no open session. API: `GET`/`PUT /business/sign-in-rules`, `POST /auth/activity`; refused refreshes now say `SIGNED_IN_ELSEWHERE` or `IDLE_TIMEOUT`. Migration `20261214090000_staff_sign_in_rules`.

### Added - Choose a female or male voice for spoken answers (2026-12-14)

- **Voice: Female | Male** is a card in Settings (for everyone whose plan includes the assistant, not only those who manage the business), with a "Play a sample" button; changing it also plays one. The choice is remembered in the browser, defaults to female, and is used for the morning brief and for answers to spoken questions on the assistant page and the floating assistant. A browser that cannot read aloud is told so.
- Browsers give no gender for a voice, so it is judged from the voice's name and only voices in the right language are used; with none of the chosen kind, the default voice is spoken higher or lower. The result depends on the voices installed on the device.

### Changed - Landing page shows voice commands (2026-12-14)

- **New "Voice commands" section** between the assistant and "How it works", with a matching link in the header: asking by microphone, hearing the answer, and that voice follows the same permissions and only reads. It says voice comes with the plans that include the assistant, and that plans with recorded voice questions also understand Filipino and mixed English. No plan names or prices are written into the page; the pricing cards still read them from the plan records.

### Changed - Landing, sign-in, sign-up and public site redesigned (2026-12-13)

- **Landing page.** A dark hero in the app's own colours, cards that match the staff screens, the assistant's example questions shown as chat bubbles, and a footer with the product's own links. The header gained a menu for small screens, which it lacked before. Sign-up links and the pricing section are left out of a self-hosted installation (`DEPLOYMENT_MODE=onprem`), which has neither.
- **Sign in and sign-up.** One framed card with an icon, larger heading and a tinted footer; the side panel lists four points about the product. Sign-up shows its three steps as a progress bar, and on a self-hosted installation explains that sign-up is not offered instead of showing a form the API would refuse. Fields, validation and error handling are unchanged.
- **Business sites.** The home page has a search box that opens the product list, a "How booking works" strip when online booking is on, and the customer sign-in and sign-up pages share the new card.

### Changed - Recorded voice questions are a plan feature (2026-12-13)

- **New plan feature `voice_transcription`** ("Recorded voice questions"). `VOICE_PROVIDER=whisper` now only applies to businesses whose plan includes it; others keep the free browser microphone, and `POST /ai/transcribe` refuses them with `FEATURE_NOT_IN_PLAN`. It also needs the assistant (`ai_assistant`).
- **Professional and Enterprise include it.** A migration adds it to those two plans in existing databases; Starter and Basic can be given it in the plan editor. Existing on-premises licences do not list it, so recordings stay off there until a new licence is issued.

### Added - Morning brief (2026-12-12)

- **"Brief me on today"** on the assistant's welcome screen (page and floating assistant), and by asking "brief me", "start my day" or "what's on today". The assistant lays the day out in the order it needs doing: what is overdue, what is due back, bookings starting and waiting for confirmation, work orders past their finish, what was collected and what is still owed. It greets by the business's own time of day and reads the brief aloud where the browser can speak.
- It only mentions what the person's role may see, takes every figure from the business's records, and changes nothing. "Give me a summary of today" still returns the plain figures.

### Added - Whisper speech option for voice questions (2026-12-12)

- **`VOICE_PROVIDER=whisper`** sends the recorded question to the API, which has an OpenAI-compatible speech-to-text service turn it into text (`POST /ai/transcribe`). It reads Filipino and mixed English better than the browser. The default stays `browser`: free, nothing sent to the server. Settings: `VOICE_TRANSCRIBE_API_KEY` (required with whisper, keep it in a secret manager), `VOICE_TRANSCRIBE_URL`, `VOICE_TRANSCRIBE_MODEL`, `VOICE_TRANSCRIBE_LANGUAGE`.
- **Nothing is kept.** The recording is held in memory for the one request: not stored, not logged, and the provider's error text is never passed on. Recordings stop after 20 seconds, the route is limited to 20 a minute per person, and it needs the same plan feature and `ai.use` permission as the assistant.
- The web app uses the server option automatically when the API reports it is on and the browser can record, and the browser's own speech otherwise.

### Added - Voice questions for the assistant (2026-12-12)

- **Ask by voice.** A microphone button beside the question box (assistant page and the floating assistant) listens, shows what it hears, asks the question and reads the answer aloud. It uses the browser's own speech, so it is free; it is hidden in browsers without it, such as Firefox.
- **Spoken questions are tidied first** on the server (`source: 'voice'` on `POST /ai/chat`): filler sounds removed, spoken numbers and spelled-out booking references turned into digits and references. Typed questions are untouched, and permissions are checked exactly as before.
- **Reusable packages.** `@rentflow/voice-core` (adapter contract, transcript clean-up, spoken-text helper; no framework) and `@rentflow/voice-react` (speech hooks), so other Next.js and NestJS products can plug in their own adapter. `RentflowVoiceAdapter` is RentFlow's.

### Changed — Assistant, page headings and New booking (2026-12-12)

- **Assistant page redesigned.** A Questions | Suggestions switch; conversations grouped by Today, Yesterday, Previous 7 days and Older, with New conversation on top; a greeting with ready-made questions as cards; answers beside the assistant's mark; one rounded box to write in.
- **The assistant from any page.** A round button at the bottom right opens a chat over the page, for people whose plan and role include the assistant. The conversation stays open from page to page; the expand button opens it on the full page; Escape closes it. It is not shown on the assistant's own page.
- **No breadcrumbs.** Page headings no longer show a "Dashboard ›" trail. A page below another, such as one booking below Bookings, has a "← Bookings" link back instead.
- **New booking redesigned** as four numbered steps (Customer, Where and when, Items, Options), each marked once filled in. Discount, note, repeat and how to book share one Options card. The summary says who, where and when above the price.
- **Security**: the page opens with how many devices you are signed in on, when and where your account was last used elsewhere, and whether your email address is verified. Signed-in devices are a list that fits any width, so phones can now see each device's dates and sign it out (the table hid both); this device comes first and is highlighted, each device has an icon for its kind, and its sign-out sits beside its name. The devices and the password form sit side by side on wide screens, and both have icon headings (also on the platform admin's profile page, which shares them).
- **Floating assistant**: on a phone it opens across the whole screen (the page behind stops scrolling) and closes from a button at the top left of its header; the round button is smaller, keeps clear of the phone's home bar, and hides while the assistant is open. On larger screens the panel gains the same top-left close. Pages leave room at the bottom on phones so the button no longer covers their last controls, and closing hands focus back to the button.
- **Audit log**: each entry reads in plain words ("Booking confirmed") with an icon for its area and the recorded action beneath, entries are grouped under the day they happened, and the record it is about links to its page (bookings, rentals, customers, products, assets, resources, categories and work orders). The record's short code now comes from the end of its id, which tells records apart (the start is the same for anything made in the same minute). A Details dialog shows what was recorded with the change, shortcuts filter the log to one area (the platform log has its own), and phones get a stacked list. The page no longer claims to record sign-ins, which it never did.
- **Agreement wording**: a Write / Preview switch shows the wording as the customer reads it, with headings and paragraphs laid out and each placeholder shown by name (an unknown one in red); old versions open in the same reading view. Placeholders are grouped (business, agreement and booking, customer, rental, money) with each name over its code, an "Unsaved changes" badge appears while editing, version history counts its versions and shows the date over the time, and every card has an icon heading.
- **Resources**: a resource's page opens with four facts (capacity, hours open each week with the number of days and the slot length, its branch, and the product it is booked as, as a link). Beside the details, "Week at a glance" draws the saved hours for each day on a 24-hour scale, with closed days marked; a resource with no hours of its own says it follows the business hours. Every card has an icon heading.
- **Assets**: an asset's page opens with four facts (operational status, physical condition with its five-mark meter and when it was last recorded, its branch, and what it cost and when), and the product under the tag is a link. The details overview no longer repeats the fields of the form below it. On wide screens the details, maintenance and movements sit in a main column, with the label and a condition timeline beside them. Every card has an icon heading, including Maintenance on resource pages. In movement tables a branch name stays on one line and a reason has room to read.
- **Products**: a product's page opens with four figures (units ready to rent with a bar, its rates for every branch, or a warning when it has none, its replacement value, and its variants and linked products). On wide screens the details, assets or stock, rates and variants sit in a main column, with pictures, linked products and the rental rules beside them. Every card has an icon heading. The product form picks its columns from its own width, so it fits the narrower column and dialogs.
- **Notification settings**: What is sent opens with one figure per channel ("14 of 19 switched on", or "Not set up" for text messages), each audience card has an icon heading and a count, channel columns have icons with the switches centred, and the text-message column is shaded while it is not set up. On a phone each notification lists its switches under it instead of a table that scrolls sideways. The reminder time sits on one line with its Save button. The tabs and Wording headings have icons, and Sent messages shows the date over the time and an icon for each channel.
- **Public site**: the tabs have icons and every card an icon heading. The Status tab puts the address in its own box with Copy and Open, shows the products customers can see and whether online booking is on as two figures, and turns the checklist into a progress bar ("4 of 5 done") with a button to put each missing item right. The Add domain button no longer stretches across the card.
- **Customers**: a customer's page now shows who they are and how to reach them (email and phone are links, with their kind, group, how long they have been a customer and the team's notes), four figures from their records (bookings in all, confirmed and not yet handed over, completed, overdue now), what they have out now with when each is due, and their latest five bookings with a link to the rest. New booking opens with the customer already chosen.
- **Refunds**: the status tabs carry icons, and each refund shows its date with the time beneath. What was paid back is a chip, blue for a deposit and grey for charges, so the two are told apart at a glance. Statuses and references no longer break across lines, and a note below the list says which time is shown.
- **Payments**: when payments wait to be checked, a reminder above the list says how many and opens them in one click. The status tabs carry icons. Each payment shows its date with the time beneath, and the booking reference, customer and branch on their own lines; references no longer break mid-word. The same table on a booking's page gets these changes too.
- **Tables**: a table no longer makes the page wider than a phone screen. Text hidden for screen readers in its header escaped the table's scroll box.
- **Rentals**: a rental opens on its period at a glance: how long until it is due back or how late it is, a bar of the time used, and the hand-over, due and return times as three steps with the notes taken at each. The customer, booking, booking total and charges added sit in one row below, with the email and phone as links. Items show the hand-over and return side by side, both inspections share one section, and charges carry an icon for their kind.
- **Customer requests**: a request opens as a conversation. The customer's message and your answer appear as messages, with who wrote each and when, and a done or declined answer is tinted to match. The customer's email and phone are links, the booking shows its current status, and a new time the customer asked for is highlighted.
- **Calendar**: the By unit timeline is wider so hour labels fit on one line, opens at the current time today (or 7 AM on other days) with a red line for now, shows the customer first on each bar, and gives each unit an icon and a Book button. Blocked time shows an icon for each asset or resource, whether the block is in force now or upcoming, and how long it lasts. The month view no longer pushes the page sideways on a phone.
- **Rental rules** groups each set of fields in its own panel with an icon (rental length, booking window, time kept free, deposit, late returns, cancelling and extending). Category and product rules show what differs as separate chips with a product or category tile, under a row showing which rules apply first. Blackout dates show a calendar leaf with the first day and the branch, and past ones are dimmed.
- **Pricing** tabs show an icon and how many rules, add-ons, and discount codes there are. Each rule has an icon for its kind and its price change as a chip, amber when it adds and green when it takes off; add-ons show whether they are a fee or an optional extra; discount codes look like a ticket and show how much of their use limit is gone. The quote stays in view beside the form, and Edit and Delete are quieter buttons with icons here, on Rental rules, and on calendar blocks.
- **Settings** has a menu of its sections (Appearance, Business profile, Regional, Tax, Business hours, Policies, Payments, Holidays) that stays beside the cards on wide screens and scrolls sideways above them on narrow ones, marking the section in view. Each card's header carries the section's icon.
- **Billing** leads with the current plan's name, price, and renewal or trial end date in a highlighted band. Usage shows an icon for each limit with the amount used in bold, the plan cards show the price for the chosen billing interval in large type with a tick beside each limit and feature, and your current plan is outlined. A self-hosted installation's licence page shows the same usage.
- **Team** opens with figures for members, active and suspended members, and invitations waiting. Each member shows their initials (filled for you) with their email under their name as a link, their branch access with a pin, and actions with icons; suspended members are dimmed. Inviting a person sits in its own card beside the invitations, each of which has a mail tile coloured by its status and its role as a chip.
- **Roles** opens with figures for built-in and custom roles, built-in roles your business changed, and roles nobody holds. Each role has a tile (a lock for Owner and Administrator, a shield for the other built-in roles, a person for custom ones), its member count with an icon, and its permissions as a count over a bar of how many of all permissions it grants; View carries an eye, and Edit and Delete are icons. A role's details group its permissions into cards with a tick beside each.
- **Branches** opens with figures for active and inactive branches, cities, and the default branch. Each branch has a store tile, its code as a tag, its city with a pin, and a new Contact column with its phone and email as links and its own time zone when it has one; the actions carry icons, Edit is a pencil, and inactive branches are dimmed.
- **The resources list** is filtered by status tabs with counts (In maintenance in amber when any), beside the search, product, and branch filters. Each row leads with the name beside a tile coloured by status, then the code as a tag, the branch with a pin, and the capacity with a people icon; inactive resources are dimmed, and clicking a row opens the resource. A product's page shows its resources the same way.
- **The assets list** is filtered by status tabs with counts (Damaged and Lost in amber when any), beside the search, product, branch, and condition filters. Each row has a tile coloured by status, the tag in monospace, the variant as a tag, the branch with a pin, and the condition beside a five-mark meter; retired assets are dimmed, and clicking a row opens the asset. A product's page shows its assets the same way.
- **Categories** opens with figures for main categories, subcategories, the products in them, and archived ones. Main categories have a folder tile and a tinted row, and subcategories sit indented under them with a smaller tile; each shows an icon for how it is tracked, a product count that opens its products, and quieter Archive and Delete buttons; archived categories are dimmed.
- **The products list** is filtered by status tabs with counts (All, Active, Draft, Archived) beside the search, category, and tracking filters. Each row has a product tile with its variant count, the SKU as a tag, the category as a chip, an icon for how it is tracked, and a bar of what can be rented now against the total, red when none can; archived products are dimmed, and clicking a row opens the product.
- **Inventory**'s stock and movements card has its two views as a segmented switch with icons and a line saying what each shows. Stock rows show a product tile, the variant as a tag, the branch with a pin, held-back counts in amber, nothing to rent in red, and a bar of rentable against held back. Movements show an icon for each kind of change, gains in green and losses in red, and who made them with initials. The same tables appear on a product's and an asset's page.
- **Maintenance** has its three tabs as one bar with icons, and the open work and open requests counted on them. Work orders and requests are filtered by status tabs with counts in place of a dropdown; each row has an icon tile for the kind of work, coloured by priority; work orders show who they are assigned to with initials and open when the row is clicked, and requests show the reporter's initials.
- **Reports** has its tabs as one bar with an icon for each report, and its ready-made periods as buttons that apply at once beside the custom dates and filters. Each report names its period in a tag above the figures, its panels have a ruled heading, and its bars are thicker and highlight on hover.
- **The ledger** opens its trial balance with a banner saying whether debits equal credits, with both totals; accounts show their code as a tag and their kind as a coloured badge, with the balance in bold. Each entry has an icon for a payment, a refund, or a deposit used, and its credit lines are indented under its debit lines.
- **Finance** offers one-click periods (Today, Last 7 days, This month, Last month, This year) beside the custom dates. Collections by day is a column chart (by month for periods over two months) whose figures are also read out to screen readers; collections by method show each method's icon and share of the total; income is split in a bar with a legend; deposits show what came in and went out beside what is held now; and the bookings that still owe money show the customer's initials.
- **The refunds list** has status tabs with counts and a branch choice that apply at once, an icon for whether a payment or a deposit was paid back, the method icon coloured by status as on payments, amounts in bold (struck through when the refund failed), and who recorded it with their initials.
- **The payments list** has status tabs with counts that apply at once (the count awaiting confirmation stands out), and the method, branch and date filters beside the search. Each payment shows an icon for its method, coloured by its status, and its amount in bold; a failed payment's amount is struck through. A booking's payments use the same table.
- **The rentals list** has its tabs as a segmented control, with the overdue count in red, a search with an icon, and richer rows: the reference with its branch, the customer with initials, the products, the period with a bar showing how much of it has gone and how long until it is due or how late it is, the status, and the charges still owed in red. Overdue rows are tinted, and a click anywhere on a row opens the rental.
- **The customers list** has status tabs with counts that apply at once, a search on its own, and richer rows: initials or a building for a company, the email and phone together, the group as a tag, and Bookings, Edit and Delete as compact buttons. A click anywhere on a row opens the customer.
- **The bookings list** has its status tabs as a segmented control with counts, and richer rows: the reference with the day it was made, the customer with initials and where the booking came from, the products, the period with its branch and length, the status, and the total. A click anywhere on a row opens the booking.
- **A booking's page** shows a progress strip (Requested, Confirmed, Handed over, Returned, or where it was closed) and keeps a summary column beside the details: the total, charges, deposit, discount code and dates, and a Manage booking card with Reschedule, No-show, Reject and Cancel. Confirm, Hand over and the rental link stay at the top. The customer, the period with how long it runs, and each product with the units it holds are shown as cards, and the history is a timeline.
- **Customer requests** is an inbox: the number waiting, status tabs and type chips that apply at once, and one card per request with its type, booking, message, new time, customer and how long it has waited. The same type icons are used in the requests shown on a booking.
- **Adding products** is a search box in the Items step, like finding a customer: each product picked is added as a line of its own, shown as a card with its name and SKU, and its quantity box (Qty) beside the remove button, and products already on the booking are marked Added. The Product dropdown on each line and the Add another product button are gone. How to book is laid out in two columns.
- **Finding a customer** lists nobody until something is typed. The matches open in a list under the search box, which the arrow keys and Enter move through, and **Add customer** is the last choice in that list, with what was typed already filled in as the name, email or phone.

### Changed — Enterprise during the demo (2026-12-12)

- While the platform marks its prices as demo prices (Platform settings), a business owner can switch to Enterprise themselves from Billing. It applies at once and nothing is invoiced; an unpaid invoice for the current period is voided. Once demo prices are switched off, Enterprise is "Contact us" again and is set by an administrator.

### Changed — Calendar (2026-12-12)

- The calendar is redesigned around a **Month | Week | Day** switch. Week and Day are new: bookings sit at their hours, overlapping ones side by side, multi-day rentals run as bars across the top, and a line marks the time now. The day timeline is now **By unit**, beside **Blocked time**.
- In Month view each booking is a small card: when it holds that day ("9 AM – 5 PM", "From 1 PM", "Until 10 AM" or "All day"), the customer, and what is booked. Two fit a day before "+n more".
- Week and Day use the same three lines: the hours, the customer and what is booked; a short booking shows what fits, and Day adds the reference and status. Multi-day bars show their dates and times, the customer and what is booked.
- A side panel holds **New booking**, a small month to jump to any day or week, the branch, and a status filter with each status's colour. The filter can hide several statuses at once and is kept in the address. Today, previous and next step by the month, week or day shown.

### Added — Inventory dashboard (2026-12-12)

- The Inventory page opens on a dashboard, above the stock list and movement history. It shows units free, in use and out of service (a ring chart), the replacement value of the stock, products short of units, units added and removed month by month (3, 6 or 12 months, with a table view), recent movements, the most booked products of the last 30 days, each branch's share of units in use, stock by category, and the units most recently taken out of service. The assistant panel sits beside the charts. Receive stock and Register an asset are on the dashboard; a refresh button recounts.
- `GET /api/v1/inventory/dashboard` (`inventory.read`) returns every figure in one answer, limited to the reader's branches. Booking demand is included only for those who may read bookings.

### Changed — Form inputs (2026-12-12)

- Text boxes, dropdowns and text areas across the app share a new look: a softly tinted field with a clearer border that darkens on hover, turns to the card colour with a wider focus ring when active, and is tinted red when its value is refused. Disabled fields are greyed, and a file input's button reads as part of the field. Sizes are unchanged, so no form's layout moves. Checkboxes use the same focus ring.

### Added — Houses and rooms business type (2026-12-12)

- A new business type and category template, **Houses and rooms** (houses, apartments, rooms and bed spaces rented by the night or month). Each house or room is one unit with its own calendar; the template records property type, bedrooms, bathrooms, how many it sleeps, furnishing and amenities on the listing, unit or room number, address and floor area on the unit, and occupants on the booking, with an inspection at hand-over and return and a valid ID required. It appears on sign-up step 2 and under Add from template. The landing page's list of rentals names it.

### Changed — Main categories are limited by plan, with extra categories as an add-on (2026-12-12)

- **Every main category counts.** The plan's category limit (Starter 1, Basic 2, Professional 5, Enterprise none) now covers every active main category, whether it came from a template or was created blank. Before, only template categories counted and a blank one went round the limit. Subcategories and archived categories are not counted. The API checks the limit when a main category is created, restored from the archive, or made out of a subcategory.
- **Extra categories.** A business can pay for main categories beyond its plan's on Billing → Extra categories (`POST /billing/extra-categories`, needs `billing.manage`). The price is one platform setting, per category per month (Admin → Settings, default ₱299.00 as a proposal; a year is twelve times it; empty means extras are not sold).
  - In a trial an extra applies at once and is on the first invoice.
  - On a paid subscription it applies at once and an invoice is issued for the rest of the current period.
  - Every renewal invoice carries a line for the extras held.
  - Fewer extras apply at once if the categories in use still fit; nothing paid for the current period is returned.
- **Screens.** Categories and the template dialog show "N of M main categories used" and, when full, link to upgrading or to the add-on. An administrator can set a business's extras in its subscription form.
- Migration `20261212090000_extra_categories` adds `subscriptions.extra_business_types`.
- A business already over its limit keeps its categories and cannot add another until it upgrades, buys extras, or archives some.

### Changed — Dropdown lists and navigation font (2026-12-12)

- **Dropdowns.** The list a dropdown opens is drawn in the app's own look (rounded card, soft highlight on hover, the chosen line tinted with a tick) in light and dark themes, instead of the operating system's list. The control is still a native select, so keyboard, screen-reader and phone behaviour are unchanged. This uses the browser's customisable select, available in Chrome and Edge; Firefox and Safari keep the platform's list until they support it.
- **Navigation.** Links in the app's side navigation and the landing page's top menu use a regular weight; the current page in the side navigation is medium rather than semibold.

### Changed — Sign-up, asset form and landing page (2026-12-12)

- **Sign-up, step 2.** The business-type cards scroll inside their own box with an always-visible scrollbar, so the page itself stays still (on windows shorter than about 700px the page still scrolls). One type is now **required**: Continue stays on the step and says so until a card is chosen, and a chosen card can be swapped but not cleared. The web form enforces this; the sign-up API still accepts a registration without a type (the administrator and on-premises paths create businesses that way).
- **Register asset.** The Product picker ends with **+ Add product…** for people who may manage the catalogue. It opens the product form in a dialog, fixed to item-by-item tracking, and selects the new product on the asset form without losing what was typed.
- **Landing page.** A new **AI Assistant** section lists what the assistant answers (availability and bookings, overdue rentals, revenue, inventory and utilisation, demand and pricing suggestions, maintenance, customer questions and how-to, daily summary), each with an example question the assistant recognises, and what it never does.

### Changed — Photographs at hand-over and return (2026-12-11)

- The photograph control on each item at hand-over and at return has two buttons: **Take photo**, which opens the camera on a phone or tablet, and **Upload photos**, which picks existing pictures. Pictures added on the screen show as thumbnails before the hand-over or return is saved. Limits are unchanged (JPEG, PNG or WebP, 10 MB each, 20 per item).

### Added — Unpaid trials are removed for good after 30 days archived (2026-12-11)

- A business archived after an unpaid trial is **deleted permanently** once it has stayed archived for **Remove archived unpaid trials after (days)** (Admin → Settings, default 30): every record, its stored files, and the sign-ins of people who belonged to nothing else, so the same email can register again. A business that ever paid a subscription invoice is never removed.
- The database does it, in one routine: `purge_unpaid_trial_tenant` (migration `20261211170000_purge_unpaid_trials`). It checks for itself that the business qualifies, is callable by the platform role only, and writes one line to `tenant_purges`. The never-delete triggers on payments, refunds, the ledger, movements and audit history now let a row go only when its business has such a line; for every other business they refuse as before, and no runtime role can write that line.
- Files are queued in `storage_deletions`; the API deletes them (every ten minutes, and straight after a cycle run from Admin).
- The billing cycle runs it as step 5 and reports `trialsPurged`.

### Changed — An unpaid trial is locked, then archived (2026-12-11)

- When a free trial ends on a priced plan, the first invoice is issued and the business is **locked** (read-only) until it is paid, instead of carrying on as active. Paying the invoice unlocks it. A plan priced by agreement still becomes active.
- A trial still unpaid after **Archive unpaid trials after (days)** (Admin → Settings, default 1) is **archived**: nobody can sign in, and nothing is deleted. The billing cycle does this (step 4) and records `tenant.archived` with the reason.
- Administrators can **restore** an archived business (`POST /platform/tenants/:id/restore`, a Restore button on the tenant page). A restored unpaid trial gets its days again before the cycle archives it.
- The business is told when the trial lock starts, with the number of days before archiving. No message is sent when it is archived.

### Added — Business types limited by plan, and demo-price labels (2026-12-11)

- **One business type at sign-up, more by plan.** Step 2 of sign-up is a set of cards; choosing one replaces the other, and the API refuses more than one. Each plan has a new limit, **Business types** (Starter 1, Basic 2, Professional 5, Enterprise unlimited; editable under Admin → Plans). It counts categories made from a template; categories a business writes itself are not counted. `POST /categories/from-template` answers `PLAN_LIMIT_REACHED` past the limit, under the same lock as the other limits. `GET /categories/business-type-allowance` feeds the Add-from-template dialog, which shows what is used and links to Billing when full. A change of plan is not blocked by business types already in use.
- Migration `20261211150000_business_type_limit` adds `subscription_plans.max_business_types` and `rental_categories.template_key`; the seed marks categories that were made from a template before this.
- Licences carry `maxBusinessTypes` (`--max-business-types`); a licence issued before this reads as unlimited.
- **Demo prices.** A platform setting, on by default, marks plan prices as demo prices on the pricing page and on each business's Billing page. Switch it off under Admin → Settings once prices are final. `GET /public/plans/notice` tells the pages.

### Changed — Sign-up in three steps (2026-12-11)

- Creating a business account is now three steps: business name, business type, your details. Each step is checked before the next opens, Back keeps what was entered, and an answer the server refuses (an email already in use) reopens the step that holds it.

### Added — Business types at sign-up (2026-12-11)

- The sign-up form asks what the business rents out. Each type chosen sets up that ready-made category and its details; nothing else is created, so a boutique does not start with vehicle or court categories. Choosing none is allowed, and more can be added later from Categories → Add from template.
- `GET /public/business-types` (no session, hosted service only) lists the choices; `POST /auth/register` accepts an optional `businessTypes` list and refuses a key that is not offered. The categories are created in the same transaction as the business.

### Fixed — Web health check on Railway (2026-12-11)

- The web service answers `/healthz` for any host name. Railway's health check arrives as `healthcheck.railway.app`, which the custom-domain lookup answered with 404, so the first web deploy never became healthy. `.railway/railway.ts` now checks `/healthz`.

### Added — Railway deployment, prepared (2026-12-11)

- `.railway/railway.ts` describes the whole project for `railway config plan` / `apply`: `edge` (Caddy, the one public address), `web`, `api`, `worker`, PostgreSQL, Redis and a file bucket. No secret is in the file; Railway generates the database role passwords and signing secrets.
- `infrastructure/railway/`: a Dockerfile that builds the three services (chosen by `RENTFLOW_SERVICE`), the api's pre-deploy step (`predeploy.sh`: create the database roles on a managed PostgreSQL, migrate, seed reference data) and the edge proxy. Guide: `docs/deployment/railway.md`. Nothing has been deployed.
- `railway` added as a root dev dependency (the SDK the project file imports).

### Fixed — Web images and the site address (2026-12-11)

- The web image now includes `apps/web/public` (icons, share image, manifest), which a standalone build leaves out.
- The site address used in canonical links, share images, `robots.txt` and the sitemap is read from `APP_URL` when a request is served, not when the image is built, so one image is correct at any address.

### Added — On-premises deployment and licensing (2026-12-11)

- `DEPLOYMENT_MODE` (`cloud`, the default, or `onprem`). On-premises is one business on its own server: registering a business, plans, invoices, trials and plan changes answer `404 NOT_AVAILABLE_ON_PREMISES`, the billing job is not scheduled, `/` and `/register` lead to sign-in. With the setting left out nothing changes.
- Licences for on-premises installations: a signed file (Ed25519, checked offline) carrying the customer, expiry, grace days, features and limits. New package `packages/licensing` verifies them and holds the supplier's tool (`licence keygen | issue | inspect`). The licence feeds the existing checks through one entitlement source (`packages/database/src/saas/entitlements.ts`), so `@RequireFeature`, the limits and the read-only guard are unchanged code. Warnings start 30 days before expiry; after expiry everything works for the grace period (14 days unless the licence says otherwise), then the business is read-only. A new installation is read-only until a licence is installed. Setting the server's clock back does not revive a licence.
- `GET`/`POST /api/v1/platform/licence` (platform administrator, on-premises only), `GET /api/v1/deployment` (public: the mode), and `deployment` in `GET /auth/me`.
- Screens: the administrator's Licence page (status, what is allowed and used, upload or paste a licence); on-premises the administrator sees only Licence and Audit log, the business's Billing page becomes "Licence & usage", and banners tell staff and the administrator when the licence is close to expiry, in its grace period, expired or missing.
- Install package in `infrastructure/onprem`: a Compose file (proxy with TLS, web, API, worker, migration job, PostgreSQL, Redis, file storage) on one address, an env template, `install.sh` (secrets, migrations, reference data, the business, its owner, the administrator, the licence), `upgrade.sh`, `backup.sh`, `restore.sh`, `status.sh`, and `build-bundle.sh` for the supplier. Server commands `create-business` and `install-licence` in the API.
- One set of images serves every customer: the web image can be built with `NEXT_PUBLIC_API_URL=same-origin`, and the API takes `S3_INTERNAL_ENDPOINT` for its own calls to the file store while links are signed for the public address.
- **No production signing key exists yet.** `PRODUCTION_PUBLIC_KEYS` in `packages/licensing/src/keys.ts` is empty, so a production build accepts no licence and `build-bundle.sh` refuses to build until the supplier creates a key and adds its public half. The committed development key is trusted only in development and test.
- Docs: `docs/deployment/on-premises.md`, `docs/modules/licensing.md`.

### Added — Icons, share image and search-engine basics (2026-12-11)

- Brand assets in `apps/web/public`: `favicon.ico`, PNG icons (32, 192, 512, maskable, Apple), the share image `og.png` and `site.webmanifest`, all drawn by `infrastructure/scripts/make-brand-assets.py` from the mark in the header.
- RentFlow's own pages: a site address for metadata (`APP_URL`), Open Graph and Twitter cards, theme colours, a canonical address and schema.org data on the landing page, `/robots.txt` (staff app, platform admin and sign-in helper pages kept out) and `/sitemap.xml`.
- Each business's public site: its own `robots.txt` and `sitemap.xml` (home, catalogue and every visible product; at the root of its own domain), schema.org `LocalBusiness` on the home page and `Product` with rental prices on product pages, and the business's logo as the tab icon when it has one. On a custom domain RentFlow's icons are served for a business without a logo.

### Fixed — CI started tasks without the job's settings (2026-12-11)

- The checks job passes its settings as environment variables, which Turborepo hid from `pnpm db:seed` (`DATABASE_PLATFORM_URL is not set`). The job now sets `TURBO_ENV_MODE: loose`.

### Added — Loading screens and motion (2026-12-11)

- Each area (staff app, platform admin, public site, sign-in pages) has a route loading screen shaped like the page that is coming, and every `Suspense` boundary has the same placeholder as its fallback (`components/page-skeleton.tsx`).
- Placeholders shimmer instead of pulsing. Pages ease in when the address changes, dialogs, menus, the search results and the notifications panel pop in, and toasts slide up. The styles are in `globals.css`; people who ask their device for less motion get none of it except the spinner.

### Changed — The public site is an Enterprise feature (2026-12-11)

- New plan feature `public_site`. Without it a business's site address (and any custom domain) answers as if nothing were there, the customer portal with it, and the business cannot change the site's settings or pictures (`403 FEATURE_NOT_IN_PLAN`). The Public site page and menu entry say so.
- Migration `20261211130000_public_site_feature` adds the key to the existing Enterprise plan only. **Businesses on every other plan lose their public site**, including those in a trial, which starts on Professional by default. `online_booking` on Basic and Professional has no effect until a plan also lists `public_site`. The platform administrator can add the feature to any plan.
- The demo seed now puts Demo Rentals on Enterprise.

### Changed — Setup and Business pages, password fields, calendar key (2026-12-11)

- The Setup and Business pages (Pricing, Rental rules, Agreement wording, Public site, Notification settings, Settings, Branches, Team, Roles) now open only for people who can change what they show, which by default is Owner and Administrator. Day-to-day roles keep the read permissions the rest of the app needs. Branch manager and Rental manager no longer hold `contracts.manage` by default; `pnpm db:seed` applies that to built-in roles a business has not changed.
- Every password field has a button that shows or hides what was typed.
- The month calendar's status key moved to the top and filters: picking Pending, Confirmed or Checked out shows only those bookings.
- Fixed the "Encountered a script tag" console error from the theme script on not-found pages, and the saved theme being lost on those pages.

### Added — Editable built-in roles and more plan features (2026-12-11)

- An owner or administrator (anyone holding `roles.manage`) can change what a built-in role may do: `PUT /roles/:id/permissions`, and `POST /roles/:id/reset` to put it back. Open on every plan. Owner, Administrator and Customer cannot be changed (`409 SYSTEM_ROLE`), managing owners can never be put into another role, and nobody can grant or take away more than they hold. A changed role is marked (`roles.customized_at`) and the catalogue sync on deploy leaves it alone, so it does not pick up permissions added to the template later. Renaming or deleting a built-in role is still refused; creating custom roles is still the `custom_roles` plan feature.
- Four more plan features, checked by the API: `maintenance` (the whole maintenance module), `online_booking` (booking through the public site and portal; the catalogue stays visible), `pricing_rules` (creating and changing pricing rules and discount codes, and applying them to prices) and `notification_templates` (a business's own notification wording). Without a feature, what was set up earlier stays on record and readable but is not used: prices come from plain rates, notifications use the built-in wording, the site is browse-only.
- Migration `20261211100000_role_editing_and_module_features` adds the new keys to the plans that exist: none to Starter, online booking and pricing rules to Basic, all four to every other plan. **Businesses on Starter lose those four modules; Basic loses maintenance and notification wording.** The platform administrator can change any plan's list.
- The Roles, Maintenance, Pricing, Notification settings and Booking site screens say when something is outside the plan.

### Changed — Public booking site redesign (2026-12-11)

- The customer-facing site of each business (`/<slug>` and custom domains) has a new look that matches the staff dashboard and the landing page: a sticky header with a real menu on phones, a footer with contact details, opening hours and branches, a hero that uses the business's banner when it has one, category tiles, new product cards, a category column and removable filter chips in the catalogue, a sticky booking panel on the product page, a two-column checkout, sign-in and register pages branded for the business, and a customer portal with side navigation. A business without a logo gets a tile with its initials; a product without a picture gets a tinted placeholder.
- No change to routes, queries, validation, permissions or the API. The browser end-to-end tests are unchanged.

### Added — Demo data for local development (2026-12-11)

- `pnpm demo:seed` creates one demo business, "Demo Rentals", in the running development stack by calling the API: staff across the roles, customers, a catalogue for all three inventory models, about 70 bookings over the last three months and the next one, rentals out and overdue, payments, deposits, refunds, maintenance work and a published public site. Development only: it refuses production and any API that is not on a local host. See `docs/deployment/local-development.md`.
- `DEMO_SEED_PASSWORD` and the `DEMO_SEED_*_URL` variables in `.env.example`. The demo sign-ins are written to a git-ignored `demo-logins.txt`.

### Added — Phase 12: Audit, end-to-end tests and deployment (2026-12-10)

- A security test suite, including a check that every route refuses a caller who is not signed in unless it is on an explicit public list.
- Browser end-to-end tests (Playwright) for the 32 scenarios in the specification: `pnpm test:e2e`.
- Staging and production compose files behind a Caddy proxy, environment templates, and backup and restore scripts with a verification step.
- CI steps for backup and restore, browser tests and container image builds.
- The remaining reference documents: architecture, database schema and diagrams, API reference, security architecture, threat model, deployment, backup and recovery, end-to-end scenarios and the audit report.

### Changed

- Request bodies are limited to 100 kB, except CSV imports (1 MB).
- A request that cannot get a database connection within ten seconds is answered 503 instead of failing.
- Container images are smaller (API 858 MB to 444 MB).

### Security

- Document routes now refuse changes when the subscription has ended.
- The application's database role sees only the users connected to the current business.
- An uploaded file must start with the bytes of its announced type.
- History and money records cannot be updated or deleted by the application's database roles.
- The web application sends frame, content-type, referrer, permissions and transport security headers.

### Fixed

- The dashboard kept asking to verify the email address after it had been verified.
- "allows 1 active branches" in the plan-limit message.

### Added — Phase 11: Reports and assistant (2026-12-10)

- Reports over any period of up to a year, with branch, category and rental-type filters: bookings, rentals, stock and utilization, maintenance, customers, and money (collections, income, tax, deposits, refunds, discounts, penalties, by branch).
- Analytics for plans with advanced reports: best-earning and most rented products, underused products, busiest weekdays and hours, demand by week, conversion and returning customers.
- CSV downloads of report tables, protected against spreadsheet formula injection, recorded in the audit log.
- `GET /api/v1/reports/dashboard`: every dashboard figure in one answer (bookings by status for a period and the one before, pending bookings, open customer requests, active and overdue rentals, assets by status, the maintenance overview, and the finance summary for both periods). Sections the caller's permissions do not cover are left out. The dashboard now makes this one request instead of about twenty count requests.
- `GET /api/v1/reports/dashboard/metrics`: today at a glance, and Branches and Inventory in use cards on the dashboard.
- An assistant that answers questions from the business's own records by built-in rules, with no outside service: availability, booking status, inventory, overdue rentals, revenue, pricing suggestions, demand, utilization, maintenance, policies and hours, a daily summary, and how-to steps. It only reads, and answers only from records the person's role and branches cover.
- Private assistant conversations, helpful / not helpful feedback on answers, and suggestions worked out from the records by role and branch.
- Permissions `reports.read` and `ai.use`. Existing databases need `pnpm db:seed` once to receive them.

### Not yet

- The assistant has no language-model provider: `AI_PROVIDER=openai`, `anthropic` or `local` fall back to the built-in rules. No assistant on the public booking site, no follow-up questions, English only. No scheduled or emailed reports, no PDF files, no tax by category or discounts by code.

### Added — Phase 10: Maintenance and notifications (2026-12-10)

- Maintenance requests and work orders for assets and bookable resources, with type, priority, assignee, costs, before and after photographs, and a history per unit.
- Work that takes a unit out of service reserves its time against bookings; a unit that is booked cannot be taken out of service for that time, and a unit under maintenance cannot be allocated or handed over.
- Preventive maintenance schedules that raise work orders ahead of the due date.
- A maintenance request can be raised from damage found at a return.
- Notifications by email and inside the application for bookings, payments, returns, deposits, requests, overdue rentals, maintenance assignments, expiring customer documents and subscription trouble, with reminders before a rental starts and before it is due.
- A notification bell and inbox for staff, a notifications page for customers, per-business switches and wording, per-person preferences, and a delivery log with retries and manual resend.
- Daily removal of expired idempotency keys, old webhook events and old delivery logs.

### Not yet

- Text messages need a provider: none is connected, so they are recorded as skipped. No support tickets, no message when a pending booking expires, no maintenance for quantity-based stock.

### Added — Phase 9: Public site and customer portal (2026-12-09)

- A public booking site for every business at `/<business-address>`: profile, categories, product catalogue with search and filters, product pages with pictures, prices, a month availability calendar or day slots, and a live price breakdown. Off until the business switches it on.
- Customer accounts: one sign-in for the whole service, a separate customer record with each business. A record the business already holds is linked to an account only after the account confirms that email address.
- Online booking. A booking made online waits for the business to confirm and holds its units meanwhile (24 hours by default). It goes through the same pricing, rules and availability checks as a staff booking, and a form sent twice makes one booking.
- A customer account area: bookings, what is owed and paid, deposit, receipts, agreements, rental status, profile and addresses. A customer can reach only their own records.
- Requests from customers to cancel, move or extend a booking, or to ask a question, with a staff inbox to answer them. A request changes nothing by itself.
- Logo, banner and product pictures, served through short-lived signed links and counted against the storage limit.
- Custom domains verified by a DNS record, for plans that include them.
- Starting an online payment from the account area when a payment gateway is configured; otherwise the business's own payment instructions are shown.
- Customer pricing groups now come only from the customer record, for online bookings as for staff ones.

### Not yet

- No instant confirmation, waitlist, or guest checkout; no emails about bookings and requests (Phase 10); customers cannot upload identity documents or acknowledge an agreement remotely; sign-in on a custom domain needs the API served on the same site.

### Added — Phase 8: Payments and finance (2026-12-09)

- Payments against a booking: cash and card terminal count at once; bank transfers and e-wallet payments wait for verification. Money is applied to rental charges, the deposit, and extra charges, and never beyond what is owed.
- Security deposits held as a liability, deducted towards what the customer owes, or refunded.
- Refunds of part of a payment or of deposit held, capped by what was paid.
- A double-entry ledger with a fixed chart of accounts. Every payment, refund and deduction posts one balanced entry; the database refuses unbalanced entries and any change to history.
- `Idempotency-Key` on every money-moving request: sending it again does nothing new.
- A payment gateway adapter interface, a stand-in `sandbox` gateway, and a notification endpoint that verifies signatures and handles each event once.
- Numbered acknowledgment receipts as PDFs. These are not BIR official receipts.
- A rule for what must be paid before hand-over (nothing, the deposit, or everything), with a recorded manager override.
- Reports: collections by method and day, income by kind, tax collected, deposits, refunds, outstanding balances, ledger and trial balance.
- Screens for a booking's money, payments, refunds, finance and ledger.
- New permissions: `payments.read`, `payments.record`, `payments.verify`, `payments.refund`, `finance.read`.
- New settings: `PAYMENT_PROVIDER`, `PAYMENT_WEBHOOK_SECRET`.

### Changed

- Hand-over now asks for the rental charges and deposit to be paid first by default. Change it under business settings.
- A charge that money has gone towards can no longer be waived; refund it first.
- The API keeps the raw request body so gateway signatures can be verified.

### Not yet

- No real gateway adapter and no online payment screen; no accrual accounting; no automatic refund on cancellation.

### Added — Phase 7: Rentals, agreements, and documents (2026-12-09)

- Hand-over of a confirmed booking with a readiness check, per-unit readings, condition, checklist, and photographs.
- Rentals out, overdue, and returned; extension with a conflict check and a priced charge; extra charges; waiving a charge with a reason.
- Return with inspections, damage reports, late fees from the rental rules, damaged and missing counted stock, and a decision on whether each asset can go out again. The booking is completed and its units released.
- Rental agreements: versioned wording with placeholders, PDF generation, and a recorded acknowledgment. The acknowledgment is a record of acceptance, not an electronic signature.
- Private file storage behind the S3 API: signed upload links bound to type and size, download links that expire (120 seconds by default), and a record of every link issued.
- Customer documents with type, expiry, and staff verification. Document numbers are not stored.
- File storage counts against the plan's storage limit; usage shows it.
- Screens for the rental desk, hand-over, return, rental detail, agreement wording, and customer documents.
- New permissions: `rentals.read`, `rentals.process`, `rentals.manage`, `contracts.manage`.
- New settings: `STORAGE_URL_TTL_SECONDS`, `STORAGE_MAX_UPLOAD_MB`. The API now requires the `S3_*` settings.

### Changed

- An asset that is out past its return time is not offered to new bookings until it is back.
- Staff can hand over and take back rentals; managers extend them and decide charges.

### Not yet

- Hand-over does not verify payment or deposit, and charges cannot be collected: Phase 8.

### Added — Phase 6: Availability and bookings (2026-12-09)

- Customers: add, search, change, block, archive.
- Bookings by staff and for walk-ins, for individually tracked items, counted stock, and bookable resources; several products in one booking; chosen or automatically assigned units.
- Double booking prevented by row locks and by database exclusion constraints; tested with simultaneous requests.
- The price of every booking line is stored when it is booked and never recalculated.
- Holds that expire on their own, confirmation, rejection, cancellation, no-show, rescheduling, repeating daily or weekly series, status history, internal notes.
- Availability check, resource slots for a day, a timeline of everything at a branch, and blocked time on assets and resources.
- Discount codes are counted when a booking is confirmed and cannot pass their limit.
- The plan's monthly booking limit is enforced; usage shows bookings this month.
- Stock cannot be reduced, and assets cannot be retired or transferred, underneath current or upcoming bookings.
- Screens for customers, bookings, a new-booking form, and a calendar with month and timeline views.
- New permissions: `customers.read`, `customers.manage`, `bookings.read`, `bookings.create`, `bookings.manage`.

### Changed

- Staff can add customers and request bookings; managers confirm them. Cashiers and accountants can view both.

### Added — Phase 5: Rental rules and pricing (2026-12-09)

- Rates per product, variant, and branch: fixed, half-hourly, hourly, daily, weekly, monthly, with quantity tiers.
- Pricing rules: peak, off-peak, weekend, holiday, seasonal, customer group, long-term.
- Add-ons, mandatory service fees, and discount codes with validity window, minimum spend, and usage limit.
- Rental rules inherited from the business to a category to a product: durations, notice, buffers, business hours, deposit, late fee, cancellation refund tiers. Blackout dates.
- A deterministic pricing engine and `POST /quotes`, returning the full breakdown and any rental rule the period breaks.
- Screens for pricing, rental rules, and product rates, with a quote calculator.
- New permissions: `pricing.read`, `pricing.manage`.

### Changed

- Every staff role and the accountant can view pricing and get quotes.

### Added — Phase 4: Category and inventory engine (2026-12-09)

- Rental categories with one level of subcategories and configurable attributes (text, number, yes/no, date, choice, multiple choice) for products, individual items, and bookings.
- Thirteen category templates that can be added in one step.
- Products with variants, bundles, accessories, and add-ons; no category-specific columns.
- Three inventory models: individually tracked assets, counted stock per branch, and bookable resources with weekly schedules.
- Asset condition history, operational status, branch transfer, and retirement; an append-only movement history for all stock changes.
- Counted stock: receive, count, hold back, write off, and transfer, safe under simultaneous requests.
- CSV import (all or nothing) and export for products and assets.
- Screens for categories, products, assets, inventory, and resources; QR label for assets.
- New permissions: `catalog.read/manage`, `inventory.read/manage`.

### Changed

- JSON request bodies may be up to 1 MB (was 100 KB) so CSV imports fit.
- Staff, cashier, and rental manager roles can view the catalogue and inventory.
- The web app depends on `qrcode`.

### Added — Phase 3: SaaS administration and subscriptions (2026-12-09)

- Subscription plans as data, with Starter, Basic, Professional, and Enterprise seeded once.
- Every new business gets a trial subscription, a default branch, and settings; existing ones are backfilled by `pnpm db:seed`.
- Plan limits (users, branches), plan features, and subscription state enforced by the API; billing tables are read-only to the tenant database role.
- Invoices with immutable amounts, manual payment recording with idempotency keys, partial payments, voiding.
- Billing cycle (renewal, past due, expiry, cancellation) run hourly by the worker and on demand; owners are emailed.
- Plan upgrade with proration credit, downgrade at period end, cancel and resume.
- Platform administration API and screens: dashboard, tenants (approve, suspend, reactivate, archive), plans, invoices, settings, audit.
- Business settings, holidays, branches, and per-member branch restriction, with screens.
- `pnpm --filter @rentflow/api platform-admin` creates the first platform administrator.
- New permissions: `settings.read/manage`, `branches.read/manage`, `billing.read/manage`.
- The worker now requires `DATABASE_PLATFORM_URL`.

### Changed

- Sign-in is allowed while a business is pending approval or suspended; the session then has no business and the app explains why.
- Custom roles and the audit log are plan features (included from Basic).

### Added — Phase 2: authentication, tenant isolation, RBAC (2026-12-09)

- Identity schema with PostgreSQL row-level security enabled and forced on every tenant table; session and token tables are not readable by the runtime database role; audit tables are append-only.
- Registration, sign-in, sign-out, session list and revocation; access token in an httpOnly cookie and rotating refresh tokens with reuse detection.
- Argon2id password hashing, password policy, account lockout, uniform sign-in errors, CSRF token, Origin check, Redis rate limiting.
- Email verification, password reset, password change; emails queued on BullMQ and delivered by the worker over SMTP.
- Invitations, tenant switching, members, custom roles, permission catalogue, audit log API.
- Rules: nobody can grant or act on more access than they hold; a business always keeps one active owner.
- Web: authentication screens and the signed-in shell with overview, team, roles, security, and audit pages.
- `pnpm db:seed` synchronises permissions and system-role templates (required after deploy).
- New environment variables: `JWT_ACCESS_SECRET`, `CSRF_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `TRUST_PROXY`, `COOKIE_DOMAIN`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`. Placeholder secrets are rejected in staging and production.

### Changed

- Planned design revised: system roles are copied per tenant rather than shared; tenant scoping is an explicit `TenantDb.run()` transaction rather than automatic injection.

### Added — Phase 1: architecture and infrastructure (2026-12-09)

- Planning documents: project analysis, architecture, database design, implementation plan, development roadmap.
- pnpm + Turborepo monorepo with `apps/{api,worker,web}` and `packages/{config,database,types,validation,sdk,ui}`.
- Shared TypeScript configuration, Prettier, and ESLint with architecture boundary rules (packages cannot import apps; controllers cannot import persistence; web cannot import the database package).
- Environment schema validated at start-up; error messages name variables but never print values.
- API foundation: `/api/v1` prefix and versioning, success and error envelopes, global exception filter that never leaks internal messages, Zod validation pipe, request IDs, structured JSON logging with secret redaction, security headers, credentialed CORS restricted to configured origins, OpenAPI documentation generated from Zod schemas.
- Health endpoints: `/health/live` and `/health/ready` (PostgreSQL and Redis).
- Database foundation: three PostgreSQL roles (migrator, app, platform), initial migration with `btree_gist`, `pg_trgm`, `citext`, default privileges, and the `platform_settings` table.
- Worker foundation: BullMQ `system` queue with a scheduled heartbeat and graceful shutdown.
- Web foundation: Next.js App Router, Tailwind 4 theme tokens, light and dark mode, TanStack Query, live system status page.
- Component library: Button, Card, Badge, Skeleton.
- Typed SDK with error mapping.
- Docker Compose for PostgreSQL 18, Redis 8, RustFS (S3-compatible), and Mailpit; multi-target Dockerfile for api, worker, web, and migrations.
- GitHub Actions workflow: format, lint, typecheck, unit tests, integration tests, build.
