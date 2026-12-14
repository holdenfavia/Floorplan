/**
 * The training range instructor's room clearing lessons (close quarters battle basics, the way
 * soldiers and police are taught them in a plywood shoot house). Walk up to the instructor and press
 * E to hear the next one. The client draws a little diagram for each lesson (client/lessonart.ts,
 * matched by id).
 *
 * Text can name a key with {action}, e.g. {crouch}; the client swaps in the player's own key.
 */

export interface Lesson { id: string; title: string; text: string }

export const LESSONS: Lesson[] = [
  {
    id: 'stack',
    title: 'Stack up beside the door',
    text: 'Never stand in front of a closed door. Line up beside it with your back to the wall, the "stack". In 2v2 both of you stack on the same side, so you can go through one right after the other.',
  },
  {
    id: 'pie',
    title: 'Slice the pie',
    text: 'Clear what you can from outside first. Stand back from the doorway and step sideways in small arcs. Every step shows you a new slice of the room. Take one slice at a time, gun up, ready to fire.',
  },
  {
    id: 'funnel',
    title: 'The fatal funnel',
    text: 'The doorway is where everyone inside is aiming. Never stop in it. When you commit, go through in one smooth move and get out of the doorway. Your partner is right behind you and needs it clear.',
  },
  {
    id: 'corners',
    title: 'Hard corners first',
    text: 'Slicing the pie shows you the middle and the far side. What you can\'t see from outside are the two corners beside the door, the "hard corners". As you enter, your eyes and gun go to your hard corner first.',
  },
  {
    id: 'entries',
    title: 'Crisscross or buttonhook',
    text: 'Door in the middle of the wall (center-fed): cut across it diagonally to the far side, a crisscross. Door near a corner (corner-fed): hook around the frame and follow the wall, a buttonhook. Try both in the shoot house.',
  },
  {
    id: 'pod',
    title: 'Get to your point of domination',
    text: 'Don\'t stop just inside. Keep moving along the wall, about two metres out from the corner, until you can see the whole room. First one in goes one way, the second goes the other.',
  },
  {
    id: 'sectors',
    title: 'Own your sector',
    text: 'Split the room. You cover your half, your partner covers theirs. Never swing your gun across your partner and never walk in front of their muzzle. Trust them to clear their side.',
  },
  {
    id: 'standoff',
    title: 'Don\'t hug corners',
    text: 'Keep a gap between you and the doorframe or corner you are clearing. Hugging it pokes your gun out first and gives you no time to react. Distance gives you time, and time keeps you alive.',
  },
  {
    id: 'utility',
    title: 'Use your utility',
    text: 'A flashbang or grenade ({grenade}) through the door first, then go in right behind it while they are dazed. Or make your own door: a breaching charge on an inside wall opens an entry nobody is watching.',
  },
  {
    id: 'flow',
    title: 'Don\'t leave rooms behind you',
    text: 'Every door you walk past is a threat. Clear rooms in order. When you split up, one of you holds the hallway while the other clears. Close doors behind cleared rooms so you know what changed.',
  },
  {
    id: 'smooth',
    title: 'Slow is smooth, smooth is fast',
    text: 'Rushing gets you shot. Move steadily, stop before you take the shot ({steady} to steady your aim) and reload ({reload}) behind cover, never in a doorway. Crouch ({crouch}) behind low cover to hold an angle.',
  },
  {
    id: 'practice',
    title: 'Now go practise',
    text: 'Run the shoot house behind me. Paper targets wait in the hard corners. Then fill the big house from the terminal by it: start on Easy with Still enemies, then work up to Hard and Moving.',
  },
];
