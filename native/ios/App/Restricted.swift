import Foundation

/// The same words as src/media/restricted.ts.
func isAgeRestricted(_ c: Channel) -> Bool {
    func has(_ text: String, _ words: String) -> Bool {
        text.range(of: "(?<![a-z0-9])(?:\(words))(?![a-z0-9])", options: [.regularExpression, .caseInsensitive]) != nil
    }
    let certificates: Set = ["R", "NC-17", "TV-MA", "X", "18", "18+", "R18", "R18+", "18A", "M18", "FSK18", "MA15+"]
    var rating = (c.rating ?? "").trimmingCharacters(in: .whitespaces).uppercased()
    if rating.hasPrefix("RATED ") { rating.removeFirst(6) }
    if certificates.contains(rating) { return true }
    // "Adult Beginners" is an ordinary film, so the bare word only counts in a category.
    return c.adult == true || has(c.group, "xxx|adults?(?: only)?|porn[a-z]*|erotic[a-z]*|18 ?\\+|\\+ ?18")
        || has(c.name, "xxx|porn[a-z]*|18 ?\\+|\\+ ?18")
}
