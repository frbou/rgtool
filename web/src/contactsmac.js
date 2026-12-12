// Résultat de /api/contacts-mac : fiches existantes que Contacts n'a pas pu ranger dans la liste
// (elles appartiennent à un autre compte que la liste : Contacts l'interdit).
export function avertissementContacts(r, liste) {
  if (!r.nonRanges) return ''
  return `${r.nonRanges} fiche(s) déjà présente(s) dans Contacts n'ont pas pu être rangées dans « ${liste} »${r.nomsNonRanges ? ' : ' + r.nomsNonRanges : ''}. ` +
    "Elles sont dans un autre compte que la liste (Google, Exchange, « Sur mon Mac »…), et Contacts ne mélange pas les comptes dans une liste. " +
    "Pour chacune : dans Contacts (Présentation → Afficher les listes), glissez la fiche sur « Tous iCloud » (ou le compte qui contient la liste) pour l'y copier, puis relancez. " +
    "Si c'est le cas de la plupart de vos fiches : Contacts → Réglages → Général → Compte par défaut = leur compte, supprimez la liste créée par RG et relancez." +
    (r.erreurContacts ? ` (Message de Contacts : ${r.erreurContacts})` : '')
}
