import { db } from './db'
import { id, keys, newFood, nutrition, scale, templateSchema, type Food, type Nutrition, type Template } from './domain'

type FoodBasis = Pick<Food,'food'|'quantity'|'unit'|'source'|'estimated'> & Nutrition
const units: Record<string,readonly [string,number]> = {
  g:['mass',1], 公克:['mass',1], 克:['mass',1], kg:['mass',1000], 公斤:['mass',1000],
  ml:['volume',1], 毫升:['volume',1], l:['volume',1000], 公升:['volume',1000],
}
function unitBasis(unit:string) {
  const normalized = unit.trim().toLowerCase()
  return units[normalized] ?? [normalized,1] as const
}

export function foodBasisKey(food:FoodBasis) {
  const [unit,factor] = unitBasis(food.unit)
  return JSON.stringify([food.food.trim().toLowerCase(),food.quantity == null ? null : food.quantity * factor,
    unit,food.source,food.estimated,...keys.map(key => food[key])])
}

export function matchingFood(templates:Template[],food:FoodBasis) {
  const key = foodBasisKey(food)
  return templates.find(template => foodBasisKey(template) === key)
}

export function reuseFood(food:FoodBasis,date:string):Food {
  return {...newFood(date,''),...nutrition.parse(food),food:food.food,quantity:food.quantity,unit:food.unit,source:food.source,estimated:food.estimated}
}

export function recalculatePortion(base:FoodBasis,quantity:number|null,unit:string):Nutrition|undefined {
  const [from,fromFactor] = unitBasis(base.unit)
  const [to,toFactor] = unitBasis(unit)
  if (!from || from !== to || base.quantity == null || quantity == null || !Number.isFinite(quantity) || quantity <= 0 || base.quantity <= 0) return
  const original = base.quantity * fromFactor
  const updated = quantity * toFactor
  if (!Number.isFinite(original) || !Number.isFinite(updated)) return
  const result = scale(base,original,updated)
  if (keys.every(key => result[key] == null || Number.isFinite(result[key]))) return result
}

export function recentFoods(rows:Food[],query:string) {
  const seen = new Set<string>()
  return [...rows].sort((a,b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.createdAt.localeCompare(a.createdAt))
    .filter(row => {
      const key = foodBasisKey(row)
      if (!row.food.toLowerCase().includes(query) || seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0,12)
}

export function templateDraft(food:FoodBasis) {
  return {...nutrition.parse(food),id:id(),food:food.food,quantity:food.quantity ?? 0,unit:food.unit,
    favorite:true,basis:'portion' as const,source:food.source,estimated:food.estimated}
}

export async function setFoodFavorite(food:FoodBasis,templateId:string|undefined,favorite:boolean,database = db) {
  await database.transaction('rw',database.foodTemplates,async () => {
    const latest = templateId ? await database.foodTemplates.get(templateId) : undefined
    const existing = latest && foodBasisKey(latest) === foodBasisKey(food) ? latest : matchingFood(await database.foodTemplates.toArray(),food)
    if (existing) await database.foodTemplates.update(existing.id,{favorite})
    else if (favorite) await database.foodTemplates.add(templateSchema.parse(templateDraft(food)))
  })
}
