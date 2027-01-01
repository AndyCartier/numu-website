import type { FinishId, TileDesign } from './types'
import { getFamily } from './families'
import { FINISH_ORDER, representativeFinish } from './arrangement'

/**
 * Every visitor-facing string of the tile designer page shell, in one place so Arabic can follow later.
 * Rules: no numbers except sizes, no performance claims, no process details, no em dashes.
 */
export const COPY = {
  meta: {
    title: 'Design your tile | NUMU',
    description:
      'Shape a tile in grown mycelium and date-palm fibre, see it in a room or on your own wall, and send NUMU a brief. By NUMU, Dubai.',
    ogAlt: 'A wall of white, brown and orange relief tiles, mixed. Visualisation study.',
    /** A shared design link's preview. */
    designTitle: '{name}, a tile study | NUMU',
    designDescription: '{name}, {values}. Made with NUMU’s Design your tile. Open the link to see it close up and in a room.',
    designAlt: 'Drawing of a tile: {name}, {values}. Visualisation study {code}.',
  },
  eyebrow: 'Design your tile',
  title: 'Design your tile',
  teaser: {
    line: 'Choose a shape, a relief and a finish. See it on your wall.',
    start: 'Start designing',
    play: 'Play film',
    pause: 'Pause film',
    description: 'The film shows a tile taking shape and the finished pattern on a wall.',
  },
  intro:
    'Shape a tile in a grown material, then see it in a room or on a photo of your own wall.',
  /** The opening: the line the wall label shows while the tile rises, before its name. */
  opening: {
    line: 'Shaped by you.',
    lineShared: 'Reopened as it was left.',
  },
  /** The wall label on every render, the card and the share image. Tokens in braces are filled with fill(). */
  label: {
    with: '{a} with {b}',
    size: '{w} × {h} mm',
    hexagon: 'Hexagon, {w} mm across',
    sep: ' · ',
    study: '{tag} {code}',
    designedBy: 'Designed by',
    announce: '{name}, {finish}, {size}. Visualisation study {code}.',
  },
  steps: {
    shape: 'Shape',
    size: 'Size',
    finish: 'Finish',
    room: 'Room',
    send: 'Send',
  },
  /** The value each step shows under its word once visited. */
  stepValues: {
    size: '{w} × {h}',
    sizeHex: 'Hexagon {w}',
    sent: 'Sent',
  },
  /** Names screen readers hear for the control groups and the step line. */
  a11y: {
    views: 'View',
    steps: 'Steps',
    stepLine: 'Step {n} of {total}, {word}',
  },
  next: 'Next',
  back: 'Back',
  more: 'More below',
  /** A design kept in this browser and brought back on the next visit (saved.ts). */
  resume: {
    back: 'Your last tile is back, as you left it.',
    photo: 'Photos are never kept, so add yours again to see it on your wall.',
    startAgain: 'Start again',
    started: 'You are starting a new tile.',
    undo: 'Bring back the last one',
  },
  /** Handing the design link on before anything is sent (ShareLink). */
  shareLink: {
    title: 'My NUMU tile',
    copy: 'Copy link',
    share: 'Share link',
    copied: 'Link copied',
    manual: 'Your design link',
    roomNote: 'Want a second opinion? Send the link to anyone you are designing with. It opens this tile as it is now.',
  },
  views: { tile: 'Close up', room: 'In a room', wall: 'On a wall', photo: 'Your own wall' },
  shape: {
    blendModeName: 'How the two shapes mix',
    family: 'Choose a shape',
    presets: 'Start from',
    blendWith: 'Blend with a second shape',
    none: 'None',
    blendAmount: 'Mix',
    blendFade: 'Flow across',
    blendLayer: 'Layer over',
    depth: { label: 'Depth', left: 'Whisper', right: 'Bold' },
    softness: { label: 'Edges', left: 'Crisp', right: 'Soft' },
    vary: 'Vary',
    varyHint: 'A new take on the same shape',
  },
  size: {
    outline: 'Tile outline',
    outlines: { square: 'Square', rectangle: 'Rectangle', hexagon: 'Hexagon' },
    presets: 'Popular sizes',
    custom: 'Your size',
    width: 'Width',
    height: 'Height',
    across: 'Across',
    joint: 'Joints',
    joints: [
      { label: 'Close', mm: 1 },
      { label: 'Fine', mm: 4 },
      { label: 'Open', mm: 8 },
    ],
    bigger: "Have another size in mind? Tell us and we'll review it.",
  },
  finish: {
    intro: 'Three natural tones. Choose the one for your wall.',
    introMixed: 'Three natural tones. Use one, or play with them across the wall.',
    names: { ivory: 'White', rust: 'Orange', dark: 'Brown' },
    notes: { ivory: 'Clean and pale', rust: 'Cream white with honey and amber stains', dark: 'Deep red brown, glossy, with amber and pale growth' },
    modes: { single: 'All one', checker: 'Checker', scatter: 'Scatter', drift: 'Drift' },
    mix: 'How much of each',
    shuffle: 'Shuffle',
    drift: { horizontal: 'Across', vertical: 'Up', diagonal: 'Diagonal' },
    tap: 'Click or tap any tile on the wall to change its tone.',
    undoHand: 'Undo last tile',
    clearHand: 'Reset the tiles you changed ({n})',
    mixed: 'Mixed',
    handFull: 'You can set up to {n} tiles by hand. Undo some to change others.',
    checkerA: 'First tone',
    checkerB: 'Second tone',
    map: 'Your wall, tile by tile',
    mapHint: 'Arrow keys pick a tile. Enter or Space changes its tone.',
    modeName: 'Pattern',
    driftName: 'Direction',
    mapSay: 'Tile {x} across, {y} up: {tone}',
  },
  room: {
    intro: 'See your tiles at full scale.',
    light: 'Light',
    photo: 'Your own photo',
    photoNote: 'Your photo stays on your device unless you choose to send it.',
  },
  /** The visitor's own wall: choosing a photo, placing its corners, light and brush. */
  photo: {
    addPhoto: 'Add a photo of your wall',
    addPhotoSub: 'Drop a picture here, or tap to choose one. It stays on your device unless you choose to send it.',
    takePhoto: 'Take a photo',
    badPhoto:
      'We could not open that picture. Try a JPG or PNG, or take a fresh photo with your camera. On an iPhone, a screenshot of the photo works too.',
    notPicture: 'That file is not a picture. Please choose a photo.',
    openingPhoto: 'Opening your photo',
    largePhoto: 'This photo is too large to open here. Try a smaller copy or a screenshot of it.',
    heicPhoto:
      'This iPhone photo could not be opened. Take a screenshot of it, or export it as JPEG, and try that.',
    placeHint: 'Drag the four corners onto the corners of your wall.',
    placeHint2: 'Follow the lines where it meets the ceiling, the floor and the next wall. If the wall continues, place the corner beyond the photo.',
    widthQ: 'About how wide is the part you marked?',
    heightQ: 'And how tall?',
    heightNote: 'Worked out from the photo. If you know the height, set it here.',
    heightSet: 'Your height. The photo no longer sets it.',
    heightReset: 'Use the photo',
    shorter: 'A little shorter',
    taller: 'A little taller',
    narrower: 'A little narrower',
    wider: 'A little wider',
    undo: 'Undo corner',
    anotherWall: 'Try another wall',
    looksGood: 'This is my wall',
    changePhoto: 'Change photo',
    adjust: 'Adjust corners',
    sunHint: 'Drag the sun to change where the light comes from',
    sunLabel: 'Light. Drag to move it, or use the arrow keys.',
    paintBack: 'Bring things forward',
    paintHint: 'Brush over an edge to bring it forward. Use the eraser to reveal tiles.',
    brush: 'Brush',
    eraser: 'Eraser',
    clear: 'Clear',
    undoStroke: 'Undo stroke',
    fine: 'Fine',
    broad: 'Broad',
    size: 'Brush size',
    cornerNames: ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'],
    cornerHelp: 'Drag, or use the arrow keys to move it.',
    known: 'Use one known length',
    knownHint: 'Drag the two points to the ends of something you have measured on the wall itself: a door, a window, a shelf. Furniture in front of the wall gives the wrong tile size.',
    knownLabel: 'Its length (mm)',
    knownOff: 'Use width and height',
    knownBad: 'Move the two points further apart, on the wall.',
    knownStart: 'First end of the known length',
    knownEnd: 'Other end of the known length',
  },
  send: {
    title: 'Send us your tile',
    intro: 'We will look at your design and reply by email with next steps.',
  },
  /** The brief form (TileBriefForm moves to these from its local strings). */
  brief: {
    title: 'Send your design to NUMU',
    waitRoom: 'Preparing the room view to send with your tile.',
    roomFailed: 'The room view did not load, so a plain wall of your tiles goes with your brief.',
    intro: "A person at NUMU will look at your tile. We'll review your design and reply with next steps.",
    /** Paid sample. No price, lead time, fixing or certification here until the facts are confirmed. */
    sample: 'Want to hold it first? We can make a physical sample of your design. It is a paid sample that covers the mould and the substrate. To ask for one, write "sample" in the note under Project details.',
    keepFirst: 'Only want to keep it?', keepJump: 'Save or email it to yourself',
    keep: 'Yours to keep now: your design link, your card and a printable design pack.',
    name: 'Your name', email: 'Email', company: 'Company', phone: 'Phone or WhatsApp', projectType: 'Kind of project',
    location: 'City or country', wallSize: 'Size of the wall', timing: 'Timing', message: 'Anything you would like us to know',
    messagePlaceholder: 'The space, the mood, who it is for',
    optional: '(optional)', select: 'Choose',
    details: 'Add company, phone or a note', detailsHide: 'Hide company, phone and note',
    attach: 'Send my wall photo too', photoAlt: 'Your wall photo',
    /** What the tick changes: {@link TileDesigner} getDesignParts sends the photo, and the picture of the tiles on it, only with it. */
    attachOff: 'Not ticked: your photo and the picture of your tiles on it stay on your device. A sample room goes instead.',
    attachOn: 'Ticked: your photo and the picture of your tiles on it go to NUMU, in place of the sample room.',
    /** The same two for a photo whose corners were never confirmed: there is no picture of the tiles on it. */
    attachOffPlain: 'Not ticked: your photo stays on your device.',
    attachOnPlain: 'Ticked: your photo goes to NUMU as it is, with a sample room. Your tiles are not on it yet.',
    terms: 'What I drew or added is my own work, and I accept the', termsLink: 'design terms',
    termsNote: 'NUMU keeps the rights in its patterns, tool and moulds. Your own drawing stays yours, and NUMU may use it.',
    needTerms: 'Please tick this to send your design.',
    show: 'NUMU may show my design online and on social media, with my name', showNote: 'Your choice. We only show it if you tick this.',
    send: 'Send my design to NUMU', sending: 'Sending',
    note: 'NUMU receives your details, this card, your design link and the picture of a sample room with your tiles.',
    notePhoto: 'NUMU receives your details, this card, your design link, your photo and the picture of your tiles on it.',
    notePhotoPlain: 'NUMU receives your details, this card, your design link, your photo and the picture of a sample room with your tiles.',
    needName: 'Please tell us your name.', needEmail: 'Please check your email address.', needLocation: 'Please tell us the city or country.',
    thanks: 'Thank you. NUMU has your design.',
    thanksReply: "We'll review your design and reply with next steps to {email}.",
    thanksNote: 'An email with your design link is on its way to the same address.',
    /** When the visitor's copy could not be sent: no inbox promise. */
    thanksNoteNoCopy: 'Keep your design link. It reopens your tile exactly as you left it.',
    shareNext: 'Share it with anyone you are designing with.',
    linkLabel: 'Your design link',
    copy: 'Copy link', copied: 'Link copied',
    saveCard: 'Save the card',
    cardAlt: 'Card for your tile: {name}, {values}. Visualisation study {code}.',
    cardPending: 'Preparing your card',
    cardFile: 'study-{code}.jpg',
    failTitle: 'We could not send this from the website just now.', failTooMany: 'Please wait a few minutes and try again.',
    failFallback: 'Nothing was sent. You can email us instead; your details and the design link are already filled in:',
    failMail: 'email', mailSubject: 'Tile brief',
  },
  /** "Email me my design": the light capture (LeadCapture.tsx) and the pack it sends (leadPack.ts). Flags in leadFlags.ts. */
  lead: {
    title: 'Email me my design',
    intro: 'Your tile, its sizes and your design link, in one email you can keep, print or pass on.',
    nudge: 'Keep a copy of this design? We can email it to you.',
    nudgeOpen: 'Email it to me',
    notNow: 'Not now',
    sendAlt: 'Not ready to send a brief? We can email you the design to keep for now.',
    email: 'Email', name: 'Your name', role: 'You are',
    roles: ['An architect', 'An interior designer', 'A developer', 'A hotel or restaurant', 'A homeowner', 'Something else'],
    optional: '(optional)', select: 'Choose',
    send: 'Email me my design', sending: 'Sending',
    consent: 'We send this one email, and keep your address with this design so we can answer if you reply. No mailing list, and we never sell or share it.',
    privacy: 'Privacy',
    needEmail: 'Please check your email address.',
    sent: 'Sent to {email}. Delivery may take a minute.',
    /** The lead was kept but the email did not go out: promise nothing about the inbox. */
    sentNoEmail: 'We kept your design, but the email did not go out just now. Your link below reopens it.',
    sheet: 'Open the printable sheet',
    toBrief: "When you are ready, send the brief. We'll review your design and reply with next steps.",
    toBriefBtn: 'Go to Send',
    linkLabel: 'Your design link',
    fail: 'We could not send this just now. Please try again in a moment.',
    failTooMany: 'Please wait a few minutes and try again.',
    /** The pack email itself. */
    mail: {
      preview: 'Your tile, its sizes and the link that reopens it.',
      title: 'Your tile design',
      greeting: 'Hello {name}.', greetingNone: 'Hello.',
      lede: 'Here is the tile you shaped on https://www.numu.bio/, as you left it.',
      reopen: 'Reopen your design',
      next: "When you are ready, send the brief from your design. We'll review your design and reply with next steps. Or simply reply to this email.",
      why: 'You asked for this email on https://www.numu.bio/design-your-tile. We send it once and do not add you to a newsletter. The picture is a visualisation study. NUMU, Dubai, UAE.',
    },
  },
  /** The printable design sheet (/design-your-tile/sheet) and the facts it shares with the pack email. */
  sheet: {
    metaTitle: 'Tile design sheet, study {code} | NUMU',
    metaTitleNone: 'Tile design sheet | NUMU',
    title: 'Tile design sheet',
    print: 'Print or save as PDF',
    back: 'Back to the design',
    shape: 'Shape', outline: 'Outline', size: 'Size', joints: 'Joints', finish: 'Finish', pattern: 'Pattern', hand: 'Tiles set by hand', wall: 'On the wall shown',
    sizeHex: '{w} mm across flats',
    joint: '{label}, {mm} mm',
    drift: '{mode}, {dir}',
    wallCount: '{n} tiles, {cols} across and {rows} up, on a wall about {w} × {h} m',
    wallCountShort: '{n} tiles, {cols} across and {rows} up',
    roomCaption: '{room}, {light}',
    plainCaption: 'A plain wall of your tiles',
    cardCaption: 'Your tile, straight on',
    note: 'These pictures are renders of your design, not photographs of a finished wall.',
    next: "Next: send your brief from your design link, or write to {email}. We'll review your design and reply with next steps.",
    linkLabel: 'Your design link',
    rendering: 'Preparing the pictures',
    noGl: 'The pictures need a browser with 3D graphics turned on. Everything else on this sheet is complete.',
    invalid: 'This sheet link is not complete. Open the designer from your design link and try again.',
    open: 'Design your tile',
  },
  /** Words drawn into the card and the share image (canvas). */
  card: { site: 'numu.bio' },
  /** Email subjects and image text (briefEmail.ts). */
  email: {
    visitorSubject: 'We received your tile design, study {code}',
    teamSubject: 'New tile brief: {name}, {place}, study {code}',
    next: "We'll review your design and reply with next steps.",
    cardAlt: 'Card for your tile, study {code}',
    packSubject: 'Your NUMU tile design, study {code}',
    packTeamSubject: 'Tile design requested by email: {email}, study {code}',
  },
  share: { site: 'numu.bio/design-your-tile' },
  /** Save images (the Send step): portrait and square pictures of the tile for social posts, made on the device. */
  kit: {
    title: 'Save images',
    intro: 'Portrait and square pictures of your tile, sized for Instagram and LinkedIn. They are made on your device and each one is marked as a visualisation study.',
    make: 'Save images',
    making: 'Preparing the images',
    again: 'Make them again',
    photo: 'Include my wall photo',
    photoNote: 'These stay on your device. Nothing is sent.',
    share: 'Share',
    failed: 'The images could not be made in this browser.',
    ready: 'Your images are ready. Choose one to save it.',
    portrait: 'Portrait 4:5',
    square: 'Square 1:1',
    kinds: { closeUp: 'Close up', room: 'In the room', photo: 'Your wall' },
    file: 'numu-study-{code}-{kind}-{shape}.jpg',
    save: 'Save',
    site: 'numu.bio',
  },
  tag: 'VISUALISATION STUDY',
  /** Shown if the designer cannot start (no scripts, or its code fails to load). */
  unavailable: {
    text: 'The tile designer could not start. You can still tell us about your wall.',
    link: 'Contact NUMU',
  },
  loading: 'Preparing the tile',
  noWebgl: 'This view needs a browser with 3D graphics turned on.',
} as const

/** Fills {tokens} in a copy string: fill(COPY.label.size, { w: 300, h: 300 }) gives "300 × 300 mm". */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m))
}

/** The three lines of the wall label for a design: name ("Fluted", "Fluted with Cell") and values ("White · 300 × 300 mm"). */
export function specimenWords(d: TileDesign): { name: string; values: string } {
  const a = getFamily(d.shape.primary).name
  const name = d.shape.secondary ? fill(COPY.label.with, { a, b: getFamily(d.shape.secondary).name }) : a
  const size = d.size.outline === 'hexagon'
    ? fill(COPY.label.hexagon, { w: d.size.widthMm })
    : fill(COPY.label.size, { w: d.size.widthMm, h: d.size.heightMm })
  return { name, values: `${toneWords(d.wall)}${COPY.label.sep}${size}` }
}

/** The tones a wall uses, in a fixed order: "White", "White and Orange", "White, Orange and Brown". */
export function specimenFinishes(w: TileDesign['wall']): FinishId[] {
  const used = new Set<FinishId>()
  if (w.arrangement === 'checker') w.checker.forEach(f => used.add(f))
  else if (w.arrangement === 'scatter') {
    FINISH_ORDER.forEach(f => { if (w.mix[f] > 0) used.add(f) })
    // All set to none: the wall falls back to one tone, the same one the close-up shows.
    if (!used.size) used.add(representativeFinish(w))
  }
  else if (w.arrangement === 'drift') FINISH_ORDER.forEach(f => used.add(f))
  else used.add(w.finish)
  Object.values(w.overrides ?? {}).forEach(f => used.add(f))
  return FINISH_ORDER.filter(f => used.has(f))
}

function toneWords(w: TileDesign['wall']): string {
  const names = specimenFinishes(w).map(f => COPY.finish.names[f])
  if (!names.length) return COPY.finish.names[representativeFinish(w)]
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
