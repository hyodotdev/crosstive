//! Finds the name someone meant when they misspelled one.

/// The candidate closest to `word`, when it is close enough to be a typo.
pub fn closest<'a>(word: &str, candidates: impl IntoIterator<Item = &'a str>) -> Option<&'a str> {
    let word = word.to_lowercase();
    candidates
        .into_iter()
        .map(|candidate| (edits(&word, &candidate.to_lowercase()), candidate))
        .min()
        .filter(|(edits, candidate)| *edits <= (candidate.len() / 3).max(1))
        .map(|(_, candidate)| candidate)
}

/// How many letters to add, remove, change, or swap with the next one to turn `a` into `b`.
fn edits(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut table = vec![vec![0; b.len() + 1]; a.len() + 1];
    for i in 0..=a.len() {
        for j in 0..=b.len() {
            table[i][j] = if i == 0 || j == 0 {
                i + j
            } else {
                let same = usize::from(a[i - 1] != b[j - 1]);
                let mut least = (table[i - 1][j] + 1)
                    .min(table[i][j - 1] + 1)
                    .min(table[i - 1][j - 1] + same);
                if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                    least = least.min(table[i - 2][j - 2] + 1);
                }
                least
            };
        }
    }
    table[a.len()][b.len()]
}

#[cfg(test)]
mod tests {
    use super::closest;

    #[test]
    fn finds_a_typo_and_nothing_else() {
        let names = ["kv", "camera", "calendar", "secure-store"];
        for (word, expected) in [
            ("kvv", Some("kv")),
            ("camrea", Some("camera")),
            ("securestore", Some("secure-store")),
            ("Camera", Some("camera")),
            ("payments", None),
            ("x", None),
        ] {
            assert_eq!(closest(word, names), expected, "{word}");
        }
    }
}
