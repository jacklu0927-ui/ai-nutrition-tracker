import { displayUnit, fmtAmount, names, total, type Food, type Nutrient, type Settings } from './domain'
import { activeGoal } from './nutrition-goals'

const rules = {
  calories:{kind:'target',over:'可先調整額外點心或高熱量食物的份量。',under:'若今天的餐點已記齊，可留意正餐份量，按飢餓感補充均衡餐點。'},
  carbs:{kind:'target',over:'可適量調整主食份量，部分精緻澱粉可換成全穀類。'},
  fat:{kind:'limit',over:'可減少油炸及高脂食物的份量。'},
  saturated_fat:{kind:'limit',over:'可少選油炸或肥肉，改用較低脂的食材。'},
  trans_fat:{kind:'limit',over:'可比較包裝標示，優先選反式脂肪較低的品項。'},
  sugar:{kind:'limit',over:'可先檢視含糖飲料與甜點的份量。'},
  sodium:{kind:'limit',over:'可少用醬料、少喝湯汁，或選擇較少加工的食材。'},
  protein:{kind:'minimum',under:'可按平常食量增加魚、肉、蛋或豆製品。'},
  fiber:{kind:'minimum',under:'可在餐點中增加蔬菜、全穀類及豆類。'},
} as const satisfies Record<Nutrient,{kind:'target'|'limit'|'minimum';over?:string;under?:string}>

const thresholds = {lowEnergyRatio:.9, significantOverRatio:1.15}
const richFoods = new Set<Nutrient>(['calories','fat','saturated_fat'])
export type DietFinding = {
  key:Nutrient
  tone:'over'|'attention'|'positive'|'info'
  status:'over'|'under'|'met'|'progress'
  text:string
  advice?:string
}

export function analyzeDiet(foods:readonly Food[], settings:Settings, date:string, calendarToday:string, completed:boolean):DietFinding[] {
  const entries = foods.filter(food => food.date === date)
  if (!entries.length) return []
  const totals = total(entries)
  const needsAttention:DietFinding[] = [], positive:DietFinding[] = []
  let progress:DietFinding|undefined
  for (const [key,rule] of Object.entries(rules) as [Nutrient,typeof rules[Nutrient]][]) {
    const value = totals[key], target = activeGoal(settings,key,date,calendarToday)
    if (value == null || !Number.isFinite(value) || target == null || !Number.isFinite(target) ||
        target < 0 || (target === 0 && rule.kind !== 'limit')) continue
    const incomplete = entries.some(food => food[key] == null)
    const name = key === 'sugar' ? '總糖' : names[key]
    const amount = (value:number) => fmtAmount(value,key,displayUnit(key))
    const difference = value - target
    if ('over' in rule && difference > 0) {
      const limit = key === 'sugar' ? '參考值' : rule.kind === 'limit' && key !== 'fat' ? '上限' : '目標'
      needsAttention.push({key,status:'over',tone:target === 0 || value >= target * thresholds.significantOverRatio ? 'over' : 'attention',
        text:name + (incomplete ? '已知小計' : '已') + '超出' + limit + ' ' + amount(difference) + '。',advice:rule.over})
    } else if (completed && !incomplete) {
      if ('under' in rule && difference < 0 && (key !== 'calories' || value < target * thresholds.lowEnergyRatio)) {
        needsAttention.push({key,status:'under',tone:'attention',text:name + '低於目標 ' + amount(-difference) + '。',advice:rule.under})
      } else if (rule.kind === 'minimum' && difference >= 0) {
        positive.push({key,status:'met',tone:'positive',text:name + '已達每日目標。'})
      }
    } else if (!completed && (key === 'fiber' || (!progress && key === 'protein'))) {
      progress = {key,status:'progress',tone:'info',text:name + (incomplete ? '已知小計 ' : '目前 ') + amount(value) + '／目標 ' + amount(target) + '。'}
    }
  }
  needsAttention.sort((a,b) => Number(b.tone === 'over') - Number(a.tone === 'over'))
  const related = needsAttention.filter(item => item.status === 'over' && richFoods.has(item.key))
  if (related.length > 1) {
    related[0].advice = '可先調整額外點心、油炸與高脂食物的份量。'
    related.slice(1).forEach(item => {delete item.advice})
  }
  return [...needsAttention,...positive,...(progress ? [progress] : [])]
}
