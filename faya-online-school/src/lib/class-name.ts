// T3: the class display name built by ONE function — classes/route.ts and
// the classes import share it, so an imported class shows the same name as
// a hand-made one.
export function classNameOf(level: number, section: string): { name: string; nameAr: string } {
  return {
    name: `Grade ${level} - ${section}`,
    nameAr: `الصف ${level} - ${section}`,
  }
}
