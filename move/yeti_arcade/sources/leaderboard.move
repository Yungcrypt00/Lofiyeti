/// Yeti Arcade anchored leaderboard for Sui testnet.
///
/// One shared Leaderboard object per game (0 = Yeti Flurry, 1 = Yeti Dash),
/// created in init. Each address keeps only its personal best. Scores are
/// self-reported: anchoring proves who claimed what score and when, it does
/// not prove the run was legitimate. The live global board stays in Firebase.
module yeti_arcade::leaderboard;

use std::string::{Self, String};
use sui::event;

const MAX_ENTRIES: u64 = 10;
const MAX_NAME_BYTES: u64 = 18;
const ENameTooLong: u64 = 1;
const EInvalidGame: u64 = 2;

public struct Entry has copy, drop, store {
    player: address,
    name: String,
    score: u64,
}

public struct Leaderboard has key {
    id: UID,
    game: u8,
    entries: vector<Entry>,
    total_runs: u64,
}

public struct ScoreSubmitted has copy, drop {
    board: ID,
    game: u8,
    player: address,
    name: String,
    score: u64,
    personal_best: bool,
}

fun init(ctx: &mut TxContext) {
    transfer::share_object(Leaderboard {
        id: object::new(ctx),
        game: 0,
        entries: vector[],
        total_runs: 0,
    });
    transfer::share_object(Leaderboard {
        id: object::new(ctx),
        game: 1,
        entries: vector[],
        total_runs: 0,
    });
}

/// Submit a self-reported score. Only improves the sender personal best,
/// keeps entries sorted descending and capped at 10.
public entry fun submit(
    board: &mut Leaderboard,
    name: vector<u8>,
    score: u64,
    ctx: &TxContext,
) {
    assert!(name.length() <= MAX_NAME_BYTES, ENameTooLong);
    assert!(board.game <= 1, EInvalidGame);
    let player = ctx.sender();
    let name_str = string::utf8(name);
    board.total_runs = board.total_runs + 1;

    let mut personal_best = false;
    let mut found = false;
    let mut i = 0;
    while (i < board.entries.length()) {
        if (board.entries[i].player == player) {
            found = true;
            if (score > board.entries[i].score) {
                board.entries[i].score = score;
                board.entries[i].name = name_str;
                personal_best = true;
            };
            break
        };
        i = i + 1;
    };
    if (!found) {
        board.entries.push_back(Entry { player, name: name_str, score });
        personal_best = true;
    };

    // Insertion sort descending by score (at most 11 entries here).
    let n = board.entries.length();
    let mut a = 1;
    while (a < n) {
        let mut b = a;
        while (b > 0 && board.entries[b].score > board.entries[b - 1].score) {
            board.entries.swap(b, b - 1);
            b = b - 1;
        };
        a = a + 1;
    };
    while (board.entries.length() > MAX_ENTRIES) {
        board.entries.pop_back();
    };

    event::emit(ScoreSubmitted {
        board: object::id(board),
        game: board.game,
        player,
        name: name_str,
        score,
        personal_best,
    });
}

public fun game(board: &Leaderboard): u8 { board.game }
public fun total_runs(board: &Leaderboard): u64 { board.total_runs }
public fun entry_count(board: &Leaderboard): u64 { board.entries.length() }
