//! The part of npm's version ranges that `doctor` compares: `1.2.3`,
//! `^`, `~`, the comparison operators, spaces for "and", `||` for "or".

/// `major.minor.patch`. A pre-release or build suffix is ignored.
pub type Version = (u64, u64, u64);

/// Reads the first `1.2.3` in `text`: `v22.13.0`, `Xcode 16.1`, `17`.
pub fn parse(text: &str) -> Option<Version> {
    let start = text.find(|c: char| c.is_ascii_digit())?;
    let mut numbers = text[start..]
        .split(|c: char| !c.is_ascii_digit() && c != '.')
        .next()?
        .split('.')
        .map(|part| part.parse::<u64>().ok());
    let major = numbers.next()??;
    let minor = numbers.next().flatten().unwrap_or(0);
    let patch = numbers.next().flatten().unwrap_or(0);
    Some((major, minor, patch))
}

/// Whether `version` is inside `range`. `None` when the range uses a form
/// this module does not read.
pub fn satisfies(version: Version, range: &str) -> Option<bool> {
    let mut any = false;
    for alternative in range.split("||") {
        if all(version, alternative)? {
            any = true;
        }
    }
    Some(any)
}

fn all(version: Version, comparators: &str) -> Option<bool> {
    // `>= 1.2.3` and `>=1.2.3` are the same comparator.
    let mut words = comparators.split_whitespace().peekable();
    let mut matched = true;
    let mut seen = false;
    while let Some(word) = words.next() {
        let comparator = if word.chars().all(|c| "<>=^~".contains(c)) {
            format!("{word}{}", words.next()?)
        } else {
            word.to_owned()
        };
        matched &= one(version, &comparator)?;
        seen = true;
    }
    seen.then_some(matched)
}

fn one(version: Version, comparator: &str) -> Option<bool> {
    if comparator == "*" {
        return Some(true);
    }
    let split = comparator.find(|c: char| c.is_ascii_digit())?;
    let (operator, number) = comparator.split_at(split);
    if !number.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return None;
    }
    let bound = parse(number)?;
    Some(match operator {
        "" | "=" => version == bound,
        ">=" => version >= bound,
        ">" => version > bound,
        "<=" => version <= bound,
        "<" => version < bound,
        "~" => version >= bound && (version.0, version.1) == (bound.0, bound.1),
        "^" => {
            let ceiling = match bound {
                (0, 0, patch) => (0, 0, patch + 1),
                (0, minor, _) => (0, minor + 1, 0),
                (major, _, _) => (major + 1, 0, 0),
            };
            version >= bound && version < ceiling
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_versions_out_of_tool_output() {
        assert_eq!(parse("v22.13.0"), Some((22, 13, 0)));
        assert_eq!(parse("Xcode 16.1\nBuild version 16B40"), Some((16, 1, 0)));
        assert_eq!(parse("openjdk version \"17.0.12\" 2024"), Some((17, 0, 12)));
        assert_eq!(parse("1.0.0-rc.1"), Some((1, 0, 0)));
        assert_eq!(parse("none"), None);
    }

    #[test]
    fn matches_the_ranges_package_json_uses() {
        let node = "^22.13.0 || ^24.3.0 || >= 26.0.0";
        assert_eq!(satisfies((22, 13, 0), node), Some(true));
        assert_eq!(satisfies((22, 12, 9), node), Some(false));
        assert_eq!(satisfies((23, 0, 0), node), Some(false));
        assert_eq!(satisfies((27, 1, 0), node), Some(true));
        assert_eq!(satisfies((0, 88, 1), ">=0.88.0"), Some(true));
        assert_eq!(satisfies((0, 0, 0), "0.0.0"), Some(true));
        assert_eq!(satisfies((0, 0, 1), "0.0.0"), Some(false));
        assert_eq!(satisfies((1, 4, 0), "~1.3.0"), Some(false));
        assert_eq!(satisfies((0, 3, 9), "^0.3.1"), Some(true));
        assert_eq!(satisfies((0, 4, 0), "^0.3.1"), Some(false));
        assert_eq!(satisfies((1, 5, 0), ">=1.0.0 <2.0.0"), Some(true));
        assert_eq!(satisfies((1, 0, 0), "*"), Some(true));
    }

    #[test]
    fn does_not_guess_at_other_forms() {
        assert_eq!(satisfies((1, 0, 0), "workspace:*"), None);
        assert_eq!(satisfies((1, 0, 0), "1.x"), None);
        assert_eq!(satisfies((1, 0, 0), "latest"), None);
        assert_eq!(satisfies((1, 0, 0), ""), None);
    }
}
