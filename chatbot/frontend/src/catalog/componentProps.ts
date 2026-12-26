import type { ReactNode } from 'react'
import type { catalog, ComponentName } from './catalog'

type Catalog = typeof catalog

type ValueOf<Rule> = Rule extends { type: 'choice'; values: readonly (infer Value)[] }
  ? Value
  : Rule extends { type: 'number' }
    ? number
    : Rule extends { type: 'list' }
      ? string[]
      : string

type RequiredNames<Rules> = {
  [Name in keyof Rules]: Rules[Name] extends { required: true } ? Name : never
}[keyof Rules]

type AttributesFrom<Rules> = { [Name in RequiredNames<Rules>]: ValueOf<Rules[Name]> } & {
  [Name in Exclude<keyof Rules, RequiredNames<Rules>>]?: ValueOf<Rules[Name]>
}

export type AttributesOf<Name extends ComponentName> = AttributesFrom<Catalog[Name]['attributes']>

/** A tag that its container draws, such as Tab inside Tabs. */
export type PartName = Extract<Catalog[ComponentName]['contains'], ComponentName>
export type Part<Name extends PartName> = { attributes: AttributesOf<Name>; content: ReactNode }

/** What a component receives. It follows from its catalogue entry, so the two cannot disagree. */
export type PropsOf<Name extends ComponentName> = AttributesOf<Name> &
  (Catalog[Name]['contains'] extends PartName
    ? { parts: Part<Catalog[Name]['contains']>[] }
    : Catalog[Name]['contains'] extends 'anything'
      ? { children: ReactNode }
      : unknown)
