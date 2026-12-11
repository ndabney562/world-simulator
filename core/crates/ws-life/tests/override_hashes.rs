//! Kind 1 (illness) and kind 2 (visit) whole-state hashes pinned from the code
//! before kind 3 existed, so the generalised `answer` provably leaves them alone.
use ws_ecs::EntityId;
use ws_life::{
    Location, Schedules,
    behavior::{Behavior, Detail},
};
use ws_time::SimTime;
use ws_world::slice::population::PopulatedSlice;
const MINUTE: i64 = 60_000_000;
fn t(us: i64) -> SimTime {
    SimTime::from_micros_since_epoch(us)
}
fn world(start: i64) -> Behavior {
    let p = PopulatedSlice::new(7).unwrap();
    let s = Schedules::new(&p, t(0)).unwrap();
    Behavior::new(&p, &s, t(start)).unwrap()
}
/// First (minute, resident) at or after `from` whose logical answer satisfies `want`.
fn find(from: i64, want: impl Fn(Location) -> bool) -> (i64, EntityId) {
    let mut b = world(from);
    let ids: Vec<_> = b.residents().collect();
    for m in 0..24 * 60 {
        let at = from + m * MINUTE;
        b.advance_to(t(at)).unwrap();
        for &id in &ids {
            if want(b.snapshot(id, t(at)).unwrap().logical.location) {
                return (at, id);
            }
        }
    }
    panic!("no matching resident");
}
/// Runs `act` at `at`, then returns hashes at several later minutes (coarse and L1).
fn hashes(at: i64, id: EntityId, act: impl Fn(&mut Behavior)) -> Vec<u64> {
    let mut b = world(at);
    b.advance_to(t(at)).unwrap();
    act(&mut b);
    assert!(b.routine(id).unwrap().is_some());
    let mut out = vec![b.state_hash()];
    for m in [1, 5, 30, 90, 600, 1500] {
        b.advance_to(t(at + m * MINUTE)).unwrap();
        out.push(b.state_hash());
    }
    b.set_detail(id, Detail::L1, t(at + 1500 * MINUTE)).unwrap();
    out.push(b.state_hash());
    out
}
#[test]
fn illness_and_visit_state_hashes_are_pinned() {
    let (at, id) = find(3 * 60 * MINUTE, |l| matches!(l, Location::AtBuilding(_)));
    let home = match world(at).snapshot(id, t(at)).unwrap().logical.location {
        Location::AtBuilding(h) => h,
        _ => unreachable!(),
    };
    let visit = hashes(at, id, |b| {
        let mut p = b.prepare(t(at)).unwrap();
        p.visit(id, home, t(at + 20 * MINUTE), 5).unwrap();
        p.commit();
    });
    let ill_home = hashes(at, id, |b| {
        let mut p = b.prepare(t(at)).unwrap();
        p.afflict(id, home, t(at + 240 * MINUTE), 6).unwrap();
        p.commit();
    });
    // Illness while walking: original and homeward are both present.
    let (tat, tid) = find(7 * 60 * MINUTE, |l| matches!(l, Location::InTransit { .. }));
    let ill_walk = hashes(tat, tid, |b| {
        let home = match b.snapshot(tid, t(tat)).unwrap().logical.location {
            Location::InTransit {
                to: ws_life::Place::Building(h),
                ..
            } => h,
            Location::InTransit {
                from: ws_life::Place::Building(h),
                ..
            } => h,
            other => panic!("{other:?}"),
        };
        let mut p = b.prepare(t(tat)).unwrap();
        let r = p.afflict(tid, home, t(tat + 240 * MINUTE), 7).unwrap();
        assert!(r.original.is_some() && r.homeward.is_some());
        p.commit();
    });
    // Computed on base 0fd02e2 (before kind 3).
    assert_eq!(
        visit,
        [
            17266180454876153648,
            18100513548446291902,
            9528390855791029191,
            15286780582945552837,
            4075053773604301388,
            11660060065041831094,
            8783124527408022843,
            4840998469663917029,
        ]
    );
    assert_eq!(
        ill_home,
        [
            13965951373440558976,
            15683424407271473015,
            6873644672899849164,
            4766232627162064813,
            3809887556803622913,
            11660060065041831094,
            8783124527408022843,
            4840998469663917029,
        ]
    );
    assert_eq!(
        ill_walk,
        [
            3728624553838181503,
            1723717569399162526,
            6224388224395504905,
            9431984496288277722,
            4876920898654966703,
            2480481072181228506,
            1187818885592689715,
            2444703408612927964,
        ]
    );
}
