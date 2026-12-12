import { Button } from '@chirag127/oriz-shell/ui/button'
import { Card, CardContent } from '@chirag127/oriz-shell/ui/card'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@chirag127/oriz-shell/ui/sheet'
import { GENRES } from '../lib/genres'

interface Props {
  toc: { id: string; label: string }[]
}

function NavLinks({ toc }: Props) {
  return (
    <>
      <nav aria-label="On this page" className="mb-5">
        <p className="mb-2 px-2 text-sm font-semibold text-muted-foreground">On this page</p>
        <ul className="grid gap-1">
          {toc.map((t) => (
            <li key={t.id}>
              <Button asChild variant="ghost" size="sm" className="w-full justify-start">
                <a href={`#${t.id}`}>{t.label}</a>
              </Button>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Genres">
        <p className="mb-2 px-2 text-sm font-semibold text-muted-foreground">Genres</p>
        <ul className="grid gap-0.5">
          {GENRES.map((g) => (
            <li key={g.id}>
              <Button asChild variant="ghost" size="sm" className="w-full justify-start">
                <a href="#studio">{g.label}</a>
              </Button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}

export default function MuseSidebar({ toc }: Props) {
  return (
    <>
      <div className="mb-4 lg:hidden">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline">Genres and contents</Button>
          </SheetTrigger>
          <SheetContent side="left" className="overflow-y-auto p-4">
            <SheetHeader className="p-0">
              <SheetTitle>Menu</SheetTitle>
              <SheetDescription className="sr-only">Jump to a section or pick a genre.</SheetDescription>
            </SheetHeader>
            <NavLinks toc={toc} />
          </SheetContent>
        </Sheet>
      </div>
      <Card className="hidden w-64 shrink-0 self-start lg:block" aria-label="Muse navigation">
        <CardContent>
          <NavLinks toc={toc} />
        </CardContent>
      </Card>
    </>
  )
}
