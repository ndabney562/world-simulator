//! Save and load for the web front end (ADR 0047): a save is the seed plus the player's command
//! log, and loading replays it on a fresh planet.
//!
//! Simulation time is integer days and every rule is deterministic, so the replay lands on the
//! exact state: the save also records the state hash and day, and a load that does not match them
//! (a save from another version of the rules, or a damaged one) is refused and changes nothing.
//! The codec is deliberately tiny and versioned (`ws-persist` is the SQLite format for the
//! Vertical Slice and does not fit a browser buffer).
//!
//! Layout (little endian): magic `WSV1`, format version `u16`, seed `u64`, day `u64`, state hash
//! `u64`, op count `u32`, then each op as a tag byte and its payload.

/// First four bytes of every save.
pub const MAGIC: [u8; 4] = *b"WSV1";
/// Bump when the format, the planet rules or the campaign rules change in a way that changes
/// replays; older saves are then refused with [`LoadFailure::Version`] instead of drifting.
/// Version 2 (ADR 0050): the board became the whole Earth's places, and a cast's place id a `u16`.
pub const FORMAT_VERSION: u16 = 2;
/// Most ops a save may hold (a long free-play session still fits well under this).
pub const MAX_OPS: usize = 100_000;
/// Most days a save may span (a load replays them all on the page's thread).
pub const MAX_DAYS: u64 = 100_000;

/// One recorded command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    /// Days stepped (consecutive steps are merged).
    Step(u32),
    /// Campaign started for the side tag.
    Start(u8),
    /// Campaign ended; the planet runs on as a sandbox.
    End,
    /// A power cast at a place: power tag (1 Outbreak, 2 Disaster, 3 Aid), place id, disaster
    /// kind tag (0 = by climate).
    Cast {
        /// Power tag.
        power: u8,
        /// Place id.
        place: u16,
        /// Disaster kind tag.
        kind: u8,
    },
    /// Planetary gravity (`g_milli` = `g * 1000`) and sea-level air density (`rho_milli` = `rho * 1000`).
    /// Consecutive `SetEnv` ops are merged so slider drags do not bloat saves.
    SetEnv {
        /// Gravity in milli-g (`100..=3500`, Earth = `1000`).
        g_milli: u16,
        /// Sea-level air density in g/m³ (`50..=5000`, Earth = `1225`).
        rho_milli: u16,
    },
}

/// Why a load was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i32)]
pub enum LoadFailure {
    /// Not a save, or cut short.
    Format = -1,
    /// A save from another version of the game.
    Version = -2,
    /// The replay did not reach the recorded state.
    Mismatch = -3,
}

/// A decoded save.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Save {
    /// Planet seed.
    pub seed: u64,
    /// Day the planet had reached.
    pub day: u64,
    /// State hash the replay must reproduce.
    pub hash: u64,
    /// Fingerprint of the campaign (0 when none) the replay must reproduce.
    pub campaign: u64,
    /// Commands, oldest first.
    pub ops: Vec<Op>,
}

/// Appends `op`, merging consecutive steps or consecutive environment edits.
pub fn push(ops: &mut Vec<Op>, op: Op) {
    match (op, ops.last_mut()) {
        (Op::Step(n), Some(Op::Step(last))) => *last = last.saturating_add(n),
        (
            Op::SetEnv { g_milli, rho_milli },
            Some(Op::SetEnv {
                g_milli: lg,
                rho_milli: lr,
            }),
        ) => {
            *lg = g_milli;
            *lr = rho_milli;
        }
        _ => ops.push(op),
    }
}

impl Save {
    /// Encodes the save.
    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(42 + self.ops.len() * 5);
        out.extend_from_slice(&MAGIC);
        out.extend_from_slice(&FORMAT_VERSION.to_le_bytes());
        out.extend_from_slice(&self.seed.to_le_bytes());
        out.extend_from_slice(&self.day.to_le_bytes());
        out.extend_from_slice(&self.hash.to_le_bytes());
        out.extend_from_slice(&self.campaign.to_le_bytes());
        out.extend_from_slice(&(self.ops.len() as u32).to_le_bytes());
        for op in &self.ops {
            match *op {
                Op::Step(n) => {
                    out.push(1);
                    out.extend_from_slice(&n.to_le_bytes());
                }
                Op::Start(side) => out.extend_from_slice(&[2, side]),
                Op::End => out.push(3),
                Op::Cast { power, place, kind } => {
                    let [lo, hi] = place.to_le_bytes();
                    out.extend_from_slice(&[4, power, lo, hi, kind]);
                }
                Op::SetEnv { g_milli, rho_milli } => {
                    let [g0, g1] = g_milli.to_le_bytes();
                    let [r0, r1] = rho_milli.to_le_bytes();
                    out.extend_from_slice(&[5, g0, g1, r0, r1]);
                }
            }
        }
        out
    }

    /// Decodes a save.
    ///
    /// # Errors
    /// [`LoadFailure::Format`] for bytes that are not a save, [`LoadFailure::Version`] for a
    /// save from another format version.
    pub fn decode(bytes: &[u8]) -> Result<Self, LoadFailure> {
        let mut r = Reader(bytes);
        if r.take(4)? != MAGIC {
            return Err(LoadFailure::Format);
        }
        if u16::from_le_bytes(r.array()?) != FORMAT_VERSION {
            return Err(LoadFailure::Version);
        }
        let seed = u64::from_le_bytes(r.array()?);
        let day = u64::from_le_bytes(r.array()?);
        let hash = u64::from_le_bytes(r.array()?);
        let campaign = u64::from_le_bytes(r.array()?);
        let count = u32::from_le_bytes(r.array()?) as usize;
        if count > MAX_OPS || day > MAX_DAYS {
            return Err(LoadFailure::Format);
        }
        let mut ops = Vec::with_capacity(count);
        for _ in 0..count {
            let op = match r.take(1)?[0] {
                1 => Op::Step(u32::from_le_bytes(r.array()?)),
                2 => Op::Start(r.take(1)?[0]),
                3 => Op::End,
                4 => {
                    let b = r.take(4)?;
                    Op::Cast {
                        power: b[0],
                        place: u16::from_le_bytes([b[1], b[2]]),
                        kind: b[3],
                    }
                }
                5 => {
                    let b = r.take(4)?;
                    Op::SetEnv {
                        g_milli: u16::from_le_bytes([b[0], b[1]]),
                        rho_milli: u16::from_le_bytes([b[2], b[3]]),
                    }
                }
                _ => return Err(LoadFailure::Format),
            };
            ops.push(op);
        }
        if !r.0.is_empty() {
            return Err(LoadFailure::Format);
        }
        Ok(Self {
            seed,
            day,
            hash,
            campaign,
            ops,
        })
    }
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], LoadFailure> {
        if self.0.len() < n {
            return Err(LoadFailure::Format);
        }
        let (head, rest) = self.0.split_at(n);
        self.0 = rest;
        Ok(head)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], LoadFailure> {
        let mut a = [0; N];
        a.copy_from_slice(self.take(N)?);
        Ok(a)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_merge_and_the_codec_round_trips() {
        let mut ops = Vec::new();
        push(&mut ops, Op::Start(2));
        push(&mut ops, Op::Step(1));
        push(&mut ops, Op::Step(2));
        push(
            &mut ops,
            Op::Cast {
                power: 1,
                place: 2_999,
                kind: 0,
            },
        );
        push(&mut ops, Op::End);
        push(
            &mut ops,
            Op::SetEnv {
                g_milli: 1_500,
                rho_milli: 1_225,
            },
        );
        push(
            &mut ops,
            Op::SetEnv {
                g_milli: 2_000,
                rho_milli: 600,
            },
        );
        assert_eq!(ops.len(), 5);
        assert_eq!(ops[1], Op::Step(3));
        assert_eq!(
            ops[4],
            Op::SetEnv {
                g_milli: 2_000,
                rho_milli: 600,
            }
        );
        let save = Save {
            seed: 9,
            day: 3,
            hash: 0xDEAD_BEEF_0123_4567,
            campaign: 77,
            ops,
        };
        assert_eq!(Save::decode(&save.encode()), Ok(save));
    }

    #[test]
    fn bad_bytes_are_refused_not_trusted() {
        let save = Save {
            seed: 1,
            day: 0,
            hash: 0,
            campaign: 0,
            ops: vec![Op::Step(5)],
        };
        let good = save.encode();
        assert_eq!(Save::decode(&[]), Err(LoadFailure::Format));
        assert_eq!(
            Save::decode(&good[..good.len() - 1]),
            Err(LoadFailure::Format)
        );
        let mut junk = good.clone();
        junk[0] = b'X';
        assert_eq!(Save::decode(&junk), Err(LoadFailure::Format));
        let mut old = good.clone();
        old[4] = 1; // version 1, the twelve-city board
        assert_eq!(Save::decode(&old), Err(LoadFailure::Version));
        let mut trailing = good;
        trailing.push(0);
        assert_eq!(Save::decode(&trailing), Err(LoadFailure::Format));
        let long = Save {
            seed: 1,
            day: MAX_DAYS + 1,
            hash: 0,
            campaign: 0,
            ops: vec![Op::Step(u32::MAX)],
        };
        assert_eq!(Save::decode(&long.encode()), Err(LoadFailure::Format));
    }
}
