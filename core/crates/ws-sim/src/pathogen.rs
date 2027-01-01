//! Pathogens (ADR 0048): the kinds of outbreak a god can cast, each with its own spread and
//! lethality numbers in the planet sim and its own look at cell scale in the micro sim.
//!
//! [`Pathogen::Virus`] is the original plague and its numbers are exactly the planet sim's
//! historic constants, so the campaign's balance and every saved hash of a virus-only run are
//! unchanged. The others trade speed against reach and lethality.

/// A kind of outbreak.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(u8)]
pub enum Pathogen {
    /// The original plague: fast and far-reaching, lightly lethal. 120 nm virions.
    #[default]
    Virus = 0,
    /// Slower, a little deadlier, travels less. Rod-shaped cells of about 2 µm.
    Bacterium = 1,
    /// Slow and stubborn: lingers for months, crawls along the routes. Spores of about 5 µm.
    Fungus = 2,
    /// Almost no spread, but by far the deadliest to those it reaches. Misfolded protein clumps.
    Prion = 3,
}

/// The planet-scale numbers of a pathogen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Profile {
    /// Daily logistic growth, percent of the infected, scaled by the susceptible share.
    pub growth_pct: u128,
    /// The same while a disaster is unfolding in the city.
    pub growth_disaster_pct: u128,
    /// Daily deaths per thousand infected (rounded up).
    pub lethality_per_mille: u64,
    /// Floor of the daily chance, parts per million, that a corridor carries it.
    pub spread_base_ppm: u64,
    /// Ceiling of that chance.
    pub spread_max_ppm: u64,
    /// Days a freshly spread outbreak lasts.
    pub spread_duration_days: u32,
}

/// Deterministic integer-permille (`0..=1000`) countermeasure and persistence profile
/// for each pathogen archetype (GQ-2027-01-01-11). Additive to [`Profile`] so historic
/// Virus simulation hashes remain bit-for-bit unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CountermeasureProfile {
    /// Environmental/surface fomite persistence per tick (`0..=1000`).
    pub surface_persistence_permille: u16,
    /// Antigenic / antimicrobial resistance drift pressure (`0..=1000`).
    pub mutation_drift_permille: u16,
    /// Maximum achievable vaccine efficacy ceiling (`0..=1000`).
    pub vaccine_efficacy_cap_permille: u16,
    /// Clinical drug/antiviral/antibiotic efficacy (`0..=1000`).
    pub drug_efficacy_permille: u16,
    /// Supply-chain ban / environmental decontamination efficacy (`0..=1000`).
    pub supply_chain_ban_efficacy_permille: u16,
}

/// Every pathogen, by tag.
pub const ALL: [Pathogen; 4] = [
    Pathogen::Virus,
    Pathogen::Bacterium,
    Pathogen::Fungus,
    Pathogen::Prion,
];

impl Pathogen {
    /// Decodes the tag (`0..=3`); anything else is the virus.
    #[must_use]
    pub fn from_tag(tag: u32) -> Self {
        match tag {
            1 => Self::Bacterium,
            2 => Self::Fungus,
            3 => Self::Prion,
            _ => Self::Virus,
        }
    }

    /// The name the page shows.
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Virus => "Virus",
            Self::Bacterium => "Bacterium",
            Self::Fungus => "Fungus",
            Self::Prion => "Prion",
        }
    }

    /// Spread and lethality at planet scale.
    #[must_use]
    pub fn profile(self) -> Profile {
        match self {
            // Exactly the planet sim's historic constants.
            Self::Virus => Profile {
                growth_pct: 18,
                growth_disaster_pct: 27,
                lethality_per_mille: 4,
                spread_base_ppm: 60_000,
                spread_max_ppm: 400_000,
                spread_duration_days: 30,
            },
            Self::Bacterium => Profile {
                growth_pct: 12,
                growth_disaster_pct: 20,
                lethality_per_mille: 9,
                spread_base_ppm: 40_000,
                spread_max_ppm: 280_000,
                spread_duration_days: 30,
            },
            Self::Fungus => Profile {
                growth_pct: 7,
                growth_disaster_pct: 11,
                lethality_per_mille: 6,
                spread_base_ppm: 25_000,
                spread_max_ppm: 160_000,
                spread_duration_days: 60,
            },
            Self::Prion => Profile {
                growth_pct: 4,
                growth_disaster_pct: 5,
                lethality_per_mille: 18,
                spread_base_ppm: 10_000,
                spread_max_ppm: 70_000,
                spread_duration_days: 60,
            },
        }
    }

    /// Radius of one particle in the micro view, micrometres (the virus keeps ADR 0046's).
    #[must_use]
    pub fn particle_radius_um(self) -> f64 {
        match self {
            Self::Virus => 0.06,
            Self::Bacterium => 1.0,
            Self::Fungus => 2.4,
            Self::Prion => 0.012,
        }
    }

    /// Share of the virus count a host carries, in percent (bigger particles, fewer of them).
    #[must_use]
    pub fn count_pct(self) -> usize {
        match self {
            Self::Virus => 100,
            Self::Bacterium => 55,
            Self::Fungus => 35,
            Self::Prion => 100,
        }
    }

    /// Drift speed relative to the virus (percent).
    #[must_use]
    pub fn speed_pct(self) -> f64 {
        match self {
            Self::Virus => 100.0,
            Self::Bacterium => 140.0, // flagella swim
            Self::Fungus => 35.0,
            Self::Prion => 45.0,
        }
    }

    /// Deterministic countermeasure and environmental persistence profile (`0..=1000` permille).
    #[must_use]
    pub const fn countermeasures(self) -> CountermeasureProfile {
        match self {
            Self::Virus => CountermeasureProfile {
                surface_persistence_permille: 150,
                mutation_drift_permille: 85,
                vaccine_efficacy_cap_permille: 900,
                drug_efficacy_permille: 350,
                supply_chain_ban_efficacy_permille: 100,
            },
            Self::Bacterium => CountermeasureProfile {
                surface_persistence_permille: 350,
                mutation_drift_permille: 45,
                vaccine_efficacy_cap_permille: 400,
                drug_efficacy_permille: 820,
                supply_chain_ban_efficacy_permille: 250,
            },
            Self::Fungus => CountermeasureProfile {
                surface_persistence_permille: 880,
                mutation_drift_permille: 30,
                vaccine_efficacy_cap_permille: 0,
                drug_efficacy_permille: 280,
                supply_chain_ban_efficacy_permille: 400,
            },
            Self::Prion => CountermeasureProfile {
                surface_persistence_permille: 995,
                mutation_drift_permille: 0,
                vaccine_efficacy_cap_permille: 0,
                drug_efficacy_permille: 0,
                supply_chain_ban_efficacy_permille: 960,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_virus_keeps_the_historic_numbers() {
        let p = Pathogen::Virus.profile();
        assert_eq!(
            (
                p.growth_pct,
                p.growth_disaster_pct,
                p.lethality_per_mille,
                p.spread_base_ppm,
                p.spread_max_ppm,
                p.spread_duration_days
            ),
            (18, 27, 4, 60_000, 400_000, 30)
        );
        assert_eq!(Pathogen::default(), Pathogen::Virus);
    }

    #[test]
    fn every_pathogen_is_distinct_and_round_trips() {
        for (i, p) in ALL.iter().enumerate() {
            assert_eq!(Pathogen::from_tag(i as u32), *p);
            assert_eq!(*p as usize, i);
            for q in &ALL[i + 1..] {
                assert_ne!(p.profile(), q.profile());
                assert_ne!(p.label(), q.label());
            }
        }
        assert_eq!(Pathogen::from_tag(99), Pathogen::Virus);
    }

    #[test]
    fn the_prion_is_deadliest_and_spreads_least() {
        let virus = Pathogen::Virus.profile();
        let prion = Pathogen::Prion.profile();
        assert!(prion.lethality_per_mille > virus.lethality_per_mille);
        assert!(prion.growth_pct < virus.growth_pct);
        assert!(prion.spread_max_ppm < virus.spread_max_ppm);
    }

    #[test]
    fn countermeasure_profiles_encode_scientific_asymmetry() {
        let virus = Pathogen::Virus.countermeasures();
        let bact = Pathogen::Bacterium.countermeasures();
        let fungus = Pathogen::Fungus.countermeasures();
        let prion = Pathogen::Prion.countermeasures();

        // All permille fields stay within 0..=1000
        for p in ALL {
            let c = p.countermeasures();
            assert!(c.surface_persistence_permille <= 1000);
            assert!(c.mutation_drift_permille <= 1000);
            assert!(c.vaccine_efficacy_cap_permille <= 1000);
            assert!(c.drug_efficacy_permille <= 1000);
            assert!(c.supply_chain_ban_efficacy_permille <= 1000);
        }

        // Virus: highest vaccine ceiling and genetic drift
        assert!(virus.vaccine_efficacy_cap_permille > bact.vaccine_efficacy_cap_permille);
        assert!(virus.mutation_drift_permille > bact.mutation_drift_permille);
        // Bacterium: strongest clinical drug (antibiotic) efficacy
        assert!(bact.drug_efficacy_permille > virus.drug_efficacy_permille);
        assert!(bact.drug_efficacy_permille > fungus.drug_efficacy_permille);
        // Fungus: high surface persistence, no human vaccine
        assert!(fungus.surface_persistence_permille >= 850);
        assert_eq!(fungus.vaccine_efficacy_cap_permille, 0);
        // Prion: zero vaccine/drug/drift, extreme persistence, supply-chain ban primary lever
        assert_eq!(prion.vaccine_efficacy_cap_permille, 0);
        assert_eq!(prion.drug_efficacy_permille, 0);
        assert_eq!(prion.mutation_drift_permille, 0);
        assert!(prion.surface_persistence_permille > fungus.surface_persistence_permille);
        assert!(prion.supply_chain_ban_efficacy_permille >= 900);
    }
}
