//! Names and jobs for street residents, per planet city (ids as in `planet.rs`).

/// Jobs. 0..=2 are school, college and retirement; 3 does not leave home for work.
pub const JOBS: [&str; 24] = [
    "school pupil",
    "college student",
    "retired",
    "looking for work",
    "nurse",
    "teacher",
    "bus driver",
    "shop owner",
    "software developer",
    "cook",
    "builder",
    "office worker",
    "delivery rider",
    "doctor",
    "cleaner",
    "barista",
    "accountant",
    "electrician",
    "police officer",
    "artist",
    "mechanic",
    "pharmacist",
    "waiter",
    "journalist",
];

/// The job of a resident of `age`, from a draw in `0..1000`.
#[must_use]
pub fn job_for(age: u8, draw: u32) -> u8 {
    match age {
        0..=17 => 0,
        18..=21 => 1,
        66.. => 2,
        // About 6 % of working-age residents are looking for work.
        _ if draw < 60 => 3,
        _ => 4 + (draw % (JOBS.len() as u32 - 4)) as u8,
    }
}

/// Whether a resident with this job has somewhere to go each day.
#[must_use]
pub fn goes_out_to_work(job: u8) -> bool {
    job != 2 && job != 3
}

/// Every city's given names alternate men's and women's: even indices are men's names, odd ones
/// women's, so a resident's sex follows from their name and the two always agree.
struct Locale {
    given: &'static [&'static str],
    family: &'static [&'static str],
    family_first: bool,
}

const US_EAST: Locale = Locale {
    given: &[
        "James", "Maria", "Michael", "Sofia", "Anthony", "Grace", "Kevin", "Aisha", "Daniel",
        "Nora", "Luis", "Emily", "Omar", "Rachel", "Patrick", "Mei",
    ],
    family: &[
        "Murphy", "Rossi", "Garcia", "Chen", "O'Brien", "Johnson", "Haddad", "Kowalski", "Nguyen",
        "Williams", "Petrov", "Smith", "Russo", "Brown", "Khan", "Lee",
    ],
    family_first: false,
};
const JP: Locale = Locale {
    given: &[
        "Haruto", "Yui", "Sota", "Aoi", "Ren", "Hina", "Yuto", "Sakura", "Kenji", "Mio", "Takumi",
        "Rin", "Daiki", "Emi", "Hiroshi", "Yuna",
    ],
    family: &[
        "Sato",
        "Suzuki",
        "Takahashi",
        "Tanaka",
        "Watanabe",
        "Ito",
        "Yamamoto",
        "Nakamura",
        "Kobayashi",
        "Kato",
        "Yoshida",
        "Yamada",
        "Sasaki",
        "Matsumoto",
        "Inoue",
        "Kimura",
    ],
    family_first: true,
};
const GB: Locale = Locale {
    given: &[
        "Oliver", "Amelia", "Harry", "Isla", "George", "Ava", "Jack", "Priya", "Noah", "Freya",
        "Mohammed", "Lily", "Thomas", "Grace", "Leo", "Zara",
    ],
    family: &[
        "Smith", "Jones", "Taylor", "Brown", "Patel", "Wilson", "Evans", "Thomas", "Roberts",
        "Ahmed", "Walker", "Wright", "Hughes", "Green", "Hall", "Wood",
    ],
    family_first: false,
};
const FR: Locale = Locale {
    given: &[
        "Louis", "Jade", "Gabriel", "Louise", "Arthur", "Emma", "Jules", "Alice", "Adam", "Chloé",
        "Hugo", "Léa", "Nathan", "Inès", "Paul", "Camille",
    ],
    family: &[
        "Martin", "Bernard", "Dubois", "Thomas", "Robert", "Richard", "Petit", "Durand", "Leroy",
        "Moreau", "Simon", "Laurent", "Lefebvre", "Michel", "Garcia", "Benali",
    ],
    family_first: false,
};
const BR: Locale = Locale {
    given: &[
        "Miguel",
        "Helena",
        "Arthur",
        "Alice",
        "Gael",
        "Laura",
        "Heitor",
        "Manuela",
        "Davi",
        "Valentina",
        "Lucas",
        "Beatriz",
        "Pedro",
        "Júlia",
        "Rafael",
        "Ana",
    ],
    family: &[
        "Silva",
        "Santos",
        "Oliveira",
        "Souza",
        "Rodrigues",
        "Ferreira",
        "Alves",
        "Pereira",
        "Lima",
        "Gomes",
        "Costa",
        "Ribeiro",
        "Martins",
        "Carvalho",
        "Almeida",
        "Nakamura",
    ],
    family_first: false,
};
const NG: Locale = Locale {
    given: &[
        "Tunde",
        "Ngozi",
        "Chinedu",
        "Funmilayo",
        "Emeka",
        "Aisha",
        "Seun",
        "Chiamaka",
        "Ibrahim",
        "Folake",
        "Kelechi",
        "Adaeze",
        "Femi",
        "Zainab",
        "Obinna",
        "Bisola",
    ],
    family: &[
        "Adeyemi", "Okafor", "Bello", "Eze", "Ogunleye", "Nwosu", "Abubakar", "Okonkwo", "Balogun",
        "Uche", "Adebayo", "Obi", "Lawal", "Chukwu", "Afolabi", "Danjuma",
    ],
    family_first: false,
};
const EG: Locale = Locale {
    given: &[
        "Ahmed", "Fatma", "Mohamed", "Nour", "Omar", "Mariam", "Youssef", "Salma", "Mostafa",
        "Hana", "Karim", "Laila", "Tarek", "Mona", "Hassan", "Dina",
    ],
    family: &[
        "Hassan",
        "Ibrahim",
        "Mahmoud",
        "Ali",
        "Abdelrahman",
        "Mostafa",
        "Saleh",
        "Farouk",
        "Nasser",
        "Kamal",
        "Fathy",
        "Gamal",
        "Mansour",
        "Soliman",
        "Shawky",
        "Girgis",
    ],
    family_first: false,
};
const IN: Locale = Locale {
    given: &[
        "Aarav", "Ananya", "Vihaan", "Diya", "Arjun", "Saanvi", "Rohan", "Priya", "Aditya", "Isha",
        "Kabir", "Meera", "Rahul", "Neha", "Farhan", "Pooja",
    ],
    family: &[
        "Patil",
        "Sharma",
        "Deshmukh",
        "Joshi",
        "Kulkarni",
        "Shaikh",
        "Mehta",
        "Iyer",
        "Pawar",
        "Desai",
        "Naik",
        "Fernandes",
        "Gupta",
        "Kapoor",
        "Jadhav",
        "Shah",
    ],
    family_first: false,
};
const AU: Locale = Locale {
    given: &[
        "Jack",
        "Charlotte",
        "William",
        "Olivia",
        "Lachlan",
        "Mia",
        "Henry",
        "Chloe",
        "Liam",
        "Ruby",
        "Ethan",
        "Matilda",
        "Lucas",
        "Ella",
        "Cooper",
        "Mai",
    ],
    family: &[
        "Smith",
        "Jones",
        "Williams",
        "Brown",
        "Wilson",
        "Taylor",
        "Nguyen",
        "Johnson",
        "Martin",
        "White",
        "Anderson",
        "Walker",
        "Thompson",
        "Kelly",
        "Ryan",
        "Papadopoulos",
    ],
    family_first: false,
};
const US_WEST: Locale = Locale {
    given: &[
        "José", "Sophia", "Ethan", "Camila", "Daniel", "Mia", "Carlos", "Hannah", "Kevin",
        "Jasmine", "Diego", "Ashley", "Ryan", "Isabella", "Marcus", "Grace",
    ],
    family: &[
        "Hernandez",
        "Garcia",
        "Kim",
        "Martinez",
        "Lopez",
        "Johnson",
        "Nguyen",
        "Gonzalez",
        "Park",
        "Williams",
        "Rodriguez",
        "Davis",
        "Flores",
        "Tran",
        "Brown",
        "Sanchez",
    ],
    family_first: false,
};
const SG: Locale = Locale {
    given: &[
        "Wei Ming", "Hui Ling", "Ahmad", "Siti", "Rajesh", "Priya", "Jun Jie", "Xin Yi", "Hafiz",
        "Nurul", "Arjun", "Kavitha", "Zhi Hao", "Mei Ling", "Farid", "Divya",
    ],
    family: &[
        "Tan",
        "Lim",
        "Lee",
        "Ng",
        "Ong",
        "Wong",
        "Goh",
        "Chua",
        "bin Ismail",
        "binte Rahman",
        "Pillai",
        "Nair",
        "Teo",
        "Koh",
        "Chan",
        "Menon",
    ],
    family_first: false,
};
const NO: Locale = Locale {
    given: &[
        "Jakob", "Nora", "Emil", "Emma", "Noah", "Ella", "Oliver", "Maja", "Filip", "Sofie",
        "Lukas", "Ingrid", "Aksel", "Leah", "Henrik", "Amina",
    ],
    family: &[
        "Hansen",
        "Johansen",
        "Olsen",
        "Larsen",
        "Andersen",
        "Pedersen",
        "Nilsen",
        "Kristiansen",
        "Jensen",
        "Karlsen",
        "Johnsen",
        "Berg",
        "Haugen",
        "Dahl",
        "Hagen",
        "Ali",
    ],
    family_first: false,
};

fn locale(city: u32) -> &'static Locale {
    match city {
        2 => &JP,
        3 => &GB,
        4 => &FR,
        5 => &BR,
        6 => &NG,
        7 => &EG,
        8 => &IN,
        9 => &AU,
        10 => &US_WEST,
        11 => &SG,
        12 => &NO,
        _ => &US_EAST,
    }
}

/// Number of given and family names for `city`.
#[must_use]
pub fn sizes(city: u32) -> (usize, usize) {
    let l = locale(city);
    (l.given.len(), l.family.len())
}

/// Whether the resident with given-name index `given` is a woman (see [`Locale`]).
#[must_use]
pub fn is_female(given: u16) -> bool {
    given % 2 == 1
}

/// A full name in the city's order (family name first in Tokyo).
#[must_use]
pub fn full_name(city: u32, given: u16, family: u16) -> String {
    let l = locale(city);
    let (g, f) = (
        l.given[given as usize % l.given.len()],
        l.family[family as usize % l.family.len()],
    );
    if l.family_first {
        format!("{f} {g}")
    } else {
        format!("{g} {f}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn given_names_alternate_men_and_women_in_every_city() {
        // Spot checks: index 0 is a man's name and index 1 a woman's, in every city.
        let men = [
            "James", "Haruto", "Oliver", "Louis", "Miguel", "Tunde", "Ahmed", "Aarav", "Jack",
            "José", "Wei Ming", "Jakob",
        ];
        let women = [
            "Maria",
            "Yui",
            "Amelia",
            "Jade",
            "Helena",
            "Ngozi",
            "Fatma",
            "Ananya",
            "Charlotte",
            "Sophia",
            "Hui Ling",
            "Nora",
        ];
        for city in 0..=20 {
            let l = locale(city);
            assert_eq!(l.given.len() % 2, 0, "city {city}: men and women in pairs");
            assert!(
                men.contains(&l.given[0]) && !is_female(0),
                "city {city}: {}",
                l.given[0]
            );
            assert!(
                women.contains(&l.given[1]) && is_female(1),
                "city {city}: {}",
                l.given[1]
            );
        }
    }
}
