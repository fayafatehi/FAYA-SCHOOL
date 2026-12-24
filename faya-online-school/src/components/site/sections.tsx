import Image from "next/image"
import Link from "next/link"

import { FayaIcon } from "@/components/brand/icons"
import { Tx } from "@/components/site/site-text"
import type { Locale } from "@/lib/i18n/shared"
import { CLOSING, CONNECTION, STAGES, type Text } from "@/lib/site/content"

type Item = { title: Text; body: Text }
type Art = "roofs" | "hills" | "desk" | "night" | "palm" | "sea" | "board"

/** Teal opening of an inner page, with a window drawing. */
export function PageHead({
  title,
  body,
  art,
  locale,
  children,
}: Item & { art: Art; locale: Locale; children?: React.ReactNode }) {
  return (
    <div className="head on-teal">
      <div>
        <h1>{title[locale]}</h1>
        <p>{body[locale]}</p>
        {children}
      </div>
      <Image unoptimized className="pageart" src={`/brand/site/${art}.svg`} alt="" width={132} height={180} />
    </div>
  )
}

export function Commitments({ items, locale }: { items: Item[]; locale: Locale }) {
  return (
    <ul className="rows">
      {items.map((item) => (
        <li key={item.title.en}>
          <FayaIcon name="check" strokeWidth={2.4} />
          <div>
            <h3>{item.title[locale]}</h3>
            <p>{item.body[locale]}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function Steps({ items, locale }: { items: Item[]; locale: Locale }) {
  return (
    <ol className="steps">
      {items.map((item) => (
        <li key={item.title.en}>
          <h3>{item.title[locale]}</h3>
          <p>{item.body[locale]}</p>
        </li>
      ))}
    </ol>
  )
}

/** The three school stages, as arches that grow with the child. */
export function Stages({ items, locale }: { items: (Item & { grades: Text })[]; locale: Locale }) {
  return (
    <div className="stages">
      {items.map((item) => (
        <div className="stage" key={item.title.en}>
          <div className="arch">
            <b>{item.grades[locale]}</b>
            <span>{STAGES.word[locale]}</span>
          </div>
          <h3>{item.title[locale]}</h3>
          <p>{item.body[locale]}</p>
        </div>
      ))}
    </div>
  )
}

/** Three ways to join a lesson, from the most data to the least. */
export function ConnectionLevels({ locale }: { locale: Locale }) {
  return (
    <div className="split">
      <div>
        <h2>{CONNECTION.title[locale]}</h2>
        <p className="lead">{CONNECTION.body[locale]}</p>
      </div>
      <ol className="ladder">
        {CONNECTION.levels.map((level) => (
          <li key={level.title.en}>
            <svg className="sig" viewBox="0 0 56 44" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <rect
                  key={i}
                  x={4 + i * 17}
                  y={28 - i * 12}
                  width={12}
                  height={12 + i * 12}
                  rx={3}
                  fill="currentColor"
                  className={i < level.bars ? undefined : "off"}
                />
              ))}
            </svg>
            <div>
              <h3>{level.title[locale]}</h3>
              <p>{level.body[locale]}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** A table that becomes stacked cards on a phone. The first cell of a row names it. */
export function FactTable({ columns, rows, locale }: { columns: Text[]; rows: Text[][]; locale: Locale }) {
  const labelled = columns.length > 2
  return (
    <table className="cards">
      <thead>
        <tr>
          {columns.map((column) => (
            <th scope="col" key={column.en}>
              {column[locale]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={name.en}>
            <th scope="row">{name[locale]}</th>
            {cells.map((cell, i) => (
              <td key={columns[i + 1].en} data-label={labelled ? `${columns[i + 1][locale]}:` : undefined}>
                <Tx value={cell} locale={locale} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Saffron band that closes most pages. */
export function Closing({ locale }: { locale: Locale }) {
  return (
    <section className="close">
      <div>
        <h2>{CLOSING.title[locale]}</h2>
        <p>{CLOSING.body[locale]}</p>
      </div>
      <div className="btns">
        <Link className="btn main" href="/admissions">
          {CLOSING.apply[locale]}
        </Link>
        <Link className="btn ink" href="/contact">
          {CLOSING.ask[locale]}
        </Link>
      </div>
    </section>
  )
}
