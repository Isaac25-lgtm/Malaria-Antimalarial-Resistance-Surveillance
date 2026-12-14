// Names-off display: what is left out of a patient's history besides the name (owner, 14 Dec 2026, for presentations).
// HIV, sexual and reproductive health, hepatitis, TB and leprosy, mental health, epilepsy, substance use and violence:
// the diagnosis, symptom, ward, test and medicine are dropped, not just the result. The gateway applies this before
// anything reaches the browser; the app applies it again when it builds the history.
// The static medicine list covers known codes. Other non-antimalarials require a resolved
// option name before release. The owner accepted the wider list on 14 Dec 2026; clinical review is open.
import { ANTIMALARIALS, DE, DETAIL, HIDDEN_RESULTS } from './eregisters'
import codes from './sensitive-medicines.json'

const pattern = (...parts: string[]) => new RegExp([HIDDEN_RESULTS.source, ...parts].join('|'), 'i')

export const SENSITIVE_TERMS = pattern(
    String.raw`domestic violence|intimate partner|assault|\brape\b|sexual abuse|mpox|monkey\s*pox`,
    String.raw`(?:cervi(?:cal|x)|urogenital|genitourinary|prostate|ovarian|vulva|uterine).*(?:cancer|carcinoma|malignan)|(?:cancer|carcinoma|malignan).*(?:cervix|urogenital|genitourinary|prostate|ovar|vulva|uterus)`,
    String.raw`^(?!\s*malaria in pregnancy\s*$).*(?:pregnan|obstetric|antenatal|postpartum|eclampsia|miscarriage|ectopic gestation)`,
    String.raw`kaposi|crypt+oc+oc+al|india ink|(oral|vaginal) candid|sexual|urethral|genital ulcer|penile`,
    String.raw`vaginal discharge|\bhvs\b|bartholin|pelvic inflam|herpes|erectile|gender|abortion`,
    String.raw`obstetric fistula|missed periods|pregnancy test|child abuse|suicid|self[- ]?harm|overdose`,
    String.raw`alcohol|cannabis|khat|tobacco|substance|gambling|gaming|internet addiction|mental (illness`,
    String.raw`health|disorder)|psychos|psychot|psychiat|schizo|bipolar|depress|sadness|anxiety`,
    String.raw`stress disorder|obsessive|personal+ity|conduct disorder|conversion disorder|somatic symptom`,
    String.raw`somatoform|eating disorder|adjustment disorder|attention deficit|autism|dementia|alzheimer`,
    String.raw`hallucinat|delusion|epilep|nodding|\btb\b|tubercul|\bafb\b|\bigra\b|\bt(b?)st\b|naats|genexpert`,
    String.raw`truenat|plus life|\bmdr\b|rifampicin|drug susceptib|lepro|slit skin`,
)
export const SENSITIVE_MEDICINE_NAMES = pattern(
    String.raw`benzhexol|trihexyphenidyl|benztropine|benzatropine|clonazepam|zolpidem|flunitrazepam|tetrabenazine`,
    String.raw`linezolid|fluconazole|co[- ]?trimoxazole|sulfamethoxazole|sulphamethoxazole|oxytocin|carboprost|dinoprostone|progesterone`,
    String.raw`abacavir|lamivudin|zidovudin|stavudin|tenofovir|efaviren|nevirapin|dolutegrav|bictegrav|lopinav`,
    String.raw`ritonav|atazanav|darunav|emtricit|raltegrav|etravir|rilpivir|cabotegrav|dapivir|lenacapav`,
    String.raw`entecav|sofosbuv|daclatasv|velpatasv|ribavirin|c(i|y)clovir|flucytosin|amphotericin|rifampi`,
    String.raw`rifapent|rifabut|isoniaz|ethambut|pyrazinam|bedaquil|delaman|pretoman|clofazim|dapsone`,
    String.raw`cycloserin|ethionam|prothionam|terizid|aminosalicyl|streptomycin|capreomycin|kanamycin|podophyl`,
    String.raw`benzathine|spectinomycin|chlorpromaz|haloperid|fluphenaz|flupent|zuclopent|risperid|olanzap`,
    String.raw`quetiap|aripipr|clozap|trifluoperaz|lithium|amitript|nortript|clomipram|imipram|fluoxet|paroxet`,
    String.raw`sertralin|citalopram|venlafax|mirtazap|bupropion|alprazolam|acamprosat|disulfiram|buprenorph`,
    String.raw`naltrex|methadone|donepezil|memantin|methylphenid|\bcarbamaz|phenyto|phenobarb|valpro|ethosux`,
    String.raw`lamotrig|levetirac|topiram|sildenaf|tadalaf|vardenaf|dapoxet|levonorg|medroxyprog|etonog`,
    String.raw`ethinyl|norethist|desogest|contracept|condom|intrauterine|intra-uterine|misoprost|mifepris`,
    String.raw`clomiphen|clomifen|follitrop|follicle stim|gonadotrop|menotrop|pregnancy test`,
)
export const SENSITIVE_MEDICINES: ReadonlySet<string> = new Set(codes)

const NO_NAMES = new Map<string, string>()
const LISTS = new Set<string>([DE.diagnosis, DETAIL.dischargeDx, DETAIL.symptoms, DETAIL.ward])
interface Value {
    dataElement: string
    value?: string | number | null
}

/** Shown under a plainer name, so the malaria stays and the pregnancy does not (owner, 14 Dec 2026). */
const GENERAL: Record<string, string> = { 'Malaria in Pregnancy': 'Malaria' }

/** One event's values without the sensitive ones. A sensitive test or medicine keeps only its link to the visit. */
export function withoutSensitive<T extends Value>(values: T[], names: ReadonlyMap<string, string> = NO_NAMES): T[] {
    const text = (id: string) => values.filter((v) => v.dataElement === id).map((v) => String(v.value ?? '').trim())
    if (text(DE.testType).some((t) => SENSITIVE_TERMS.test(t)) || text(DE.medicine).some(code => {
        if (Object.prototype.hasOwnProperty.call(ANTIMALARIALS, code)) return false
        const name = names.get(code)?.trim()
        return SENSITIVE_MEDICINES.has(code) || !name || SENSITIVE_MEDICINE_NAMES.test(name)
    }))
        return values.filter((v) => v.dataElement === DE.parent)
    return values.flatMap((v) => {
        if (v.value == null) return [v]
        if (!LISTS.has(v.dataElement)) {
            if (v.dataElement === DE.parent || v.dataElement === DE.medicine) return [v]
            return SENSITIVE_TERMS.test(String(v.value)) ? [] : [v]
        }
        const all = String(v.value).split(',')
        const kept = [...new Set(all.filter((x) => !SENSITIVE_TERMS.test(x)).map((x) => GENERAL[x.trim()] ?? x))].join(',')
        return kept === String(v.value) ? [v] : kept ? [{ ...v, value: kept }] : []
    })
}
