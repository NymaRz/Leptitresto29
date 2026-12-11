// Les 14 allergènes majeurs (règlement UE 1169/2011), partagés par le site, l'admin et le serveur.
// `words` sert seulement à proposer une première coche dans l'admin d'après la description :
// rien n'est enregistré ni affiché sans la validation du restaurant.
export const ALLERGENS = [
  { id: 'gluten', label: 'Gluten', words: /\b(pain|bun|brioche|farine|pate a|panure|pane|chapelure|ble|seigle|orge|avoine|epeautre|biere|crepe|gaufre|cookie|biscuit|gateau|tarte|nugget|wrap|tortilla|croute|crumble)/ },
  { id: 'crustaces', label: 'Crustacés', words: /\b(crevette|crabe|homard|langoust|gambas|ecrevisse|tourteau)/ },
  { id: 'oeufs', label: 'Œufs', words: /\b(oeuf|mayo|aioli|tartare|cocktail|brioche|pate a beignet|crepe|gaufre|cookie|flan|tiramisu|meringue|gateau)/ },
  { id: 'poissons', label: 'Poissons', words: /\b(poisson|saumon|thon|cabillaud|anchois|colin|merlu|sardine|maquereau|fish)/ },
  { id: 'arachides', label: 'Arachides', words: /\b(arachide|cacahuete|peanut)/ },
  { id: 'soja', label: 'Soja', words: /\b(soja|tofu|edamame)/ },
  { id: 'lait', label: 'Lait', words: /(fromage|cheddar|cheese|raclette|blochon|comte\b|emmental|mozza|chevre|fourme|ambert|\bbleu\b|\bbrie\b|camembert|parmesan|tomme|munster|maroilles|creme|beurre|\blait\b|chantilly|yaourt|sunday|sundae|burrata|feta|ricotta|mascarpone)/ },
  { id: 'fruits-a-coque', label: 'Fruits à coque', words: /\b(noix|noisette|amande|pistache|cajou|pecan|macadamia|praline|nutella)/ },
  { id: 'celeri', label: 'Céleri', words: /\b(celeri)/ },
  { id: 'moutarde', label: 'Moutarde', words: /\b(moutarde|mustard)/ },
  { id: 'sesame', label: 'Sésame', words: /\b(sesame)/ },
  { id: 'sulfites', label: 'Sulfites', words: /\b(vin\b|cidre\b|vinaigre|cornichon|pickles|fruits secs)/ },
  { id: 'lupin', label: 'Lupin', words: /\b(lupin)/ },
  { id: 'mollusques', label: 'Mollusques', words: /\b(moule|huitre|calamar|encornet|poulpe|seiche|escargot|saint-jacques|bulot|palourde)/ },
];

export const ALLERGEN_IDS = ALLERGENS.map((a) => a.id);
const LABELS = Object.fromEntries(ALLERGENS.map((a) => [a.id, a.label]));

// Liste propre (connue, sans doublon, dans l'ordre officiel) ; null si la valeur n'est pas une liste.
export function cleanAllergens(value) {
  if (!Array.isArray(value)) return null;
  const set = new Set(value.map(String));
  return ALLERGEN_IDS.filter((id) => set.has(id));
}

export const allergenLabel = (id) => LABELS[id] || id;
export const allergenText = (ids) => (ids || []).map((id) => allergenLabel(id).toLowerCase()).join(', ');

const plain = (s) => String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

// Première coche proposée d'après le nom et la description (à vérifier par le restaurant).
export function suggestAllergens(product) {
  const text = plain(`${product.name || ''} ${product.description || ''}`);
  return ALLERGENS.filter((a) => {
    if (a.id === 'gluten' && /sans gluten/.test(text)) return false;
    return a.words.test(text);
  }).map((a) => a.id);
}
