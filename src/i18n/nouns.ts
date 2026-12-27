import type { SpeciesId } from "@/engine/species";
import type { Lang } from "./index";

/**
 * Artnamn som substantiv i löpande text: singular, plural och (svenska) neutrum för "ditt" i stället för "din". Används i återkopplingen
 * efter ett foto ("Din första fotograferade rödräv.", "Du har nu fotograferat 7 olika rödrävar.").
 */
export interface Noun { one: string; many: string; neuter?: boolean }

export const NOUNS: Record<Lang, Record<SpeciesId, Noun>> = {
  sv: {
    squirrel: { one: "ekorre", many: "ekorrar" },
    hare: { one: "skogshare", many: "skogsharar" },
    roe_deer: { one: "rådjur", many: "rådjur", neuter: true },
    red_fox: { one: "rödräv", many: "rödrävar" },
    hedgehog: { one: "igelkott", many: "igelkottar" },
    badger: { one: "grävling", many: "grävlingar" },
    beaver: { one: "bäver", many: "bävrar" },
    wild_boar: { one: "vildsvin", many: "vildsvin", neuter: true },
    moose: { one: "älg", many: "älgar" },
    capercaillie: { one: "tjäder", many: "tjädrar" },
    otter: { one: "utter", many: "uttrar" },
    lynx: { one: "lodjur", many: "lodjur", neuter: true },
    wolf: { one: "varg", many: "vargar" },
    brown_bear: { one: "brunbjörn", many: "brunbjörnar" },
    white_tailed_eagle: { one: "havsörn", many: "havsörnar" },
    reindeer: { one: "ren", many: "renar" },
    cat: { one: "katt", many: "katter" },
    red_deer: { one: "kronhjort", many: "kronhjortar" },
    mammoth: { one: "ullhårig noshörning", many: "ullhåriga noshörningar" },
    perch: { one: "abborre", many: "abborrar" },
    pike: { one: "gädda", many: "gäddor" },
    roach: { one: "mört", many: "mörtar" },
    bream: { one: "braxen", many: "braxar" },
    zander: { one: "gös", many: "gösar" },
    brown_trout: { one: "öring", many: "öringar" },
    salmon: { one: "lax", many: "laxar" },
    rainbow_trout: { one: "regnbågsöring", many: "regnbågsöringar" },
  },
  en: {
    squirrel: { one: "red squirrel", many: "red squirrels" },
    hare: { one: "mountain hare", many: "mountain hares" },
    roe_deer: { one: "roe deer", many: "roe deer" },
    red_fox: { one: "red fox", many: "red foxes" },
    hedgehog: { one: "hedgehog", many: "hedgehogs" },
    badger: { one: "badger", many: "badgers" },
    beaver: { one: "beaver", many: "beavers" },
    wild_boar: { one: "wild boar", many: "wild boar" },
    moose: { one: "moose", many: "moose" },
    capercaillie: { one: "capercaillie", many: "capercaillies" },
    otter: { one: "otter", many: "otters" },
    lynx: { one: "lynx", many: "lynxes" },
    wolf: { one: "wolf", many: "wolves" },
    brown_bear: { one: "brown bear", many: "brown bears" },
    white_tailed_eagle: { one: "white-tailed eagle", many: "white-tailed eagles" },
    reindeer: { one: "reindeer", many: "reindeer" },
    cat: { one: "cat", many: "cats" },
    red_deer: { one: "red deer", many: "red deer" },
    mammoth: { one: "woolly rhinoceros", many: "woolly rhinoceroses" },
    perch: { one: "perch", many: "perch" },
    pike: { one: "pike", many: "pike" },
    roach: { one: "roach", many: "roach" },
    bream: { one: "bream", many: "bream" },
    zander: { one: "zander", many: "zander" },
    brown_trout: { one: "brown trout", many: "brown trout" },
    salmon: { one: "salmon", many: "salmon" },
    rainbow_trout: { one: "rainbow trout", many: "rainbow trout" },
  },
};
