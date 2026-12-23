use std::collections::HashMap;
use std::fs;

fn main() {
    let pairs_data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/pottri_pairs.tsv").unwrap();
    let mut map: HashMap<String, String> = HashMap::new();
    for line in pairs_data.lines() {
        let mut parts = line.splitn(2, '\t');
        let tamil = parts.next().unwrap().to_string();
        let translit = parts.next().unwrap().to_string();
        map.insert(tamil, translit);
    }

    let p108_data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/p108_dedup.txt").unwrap();
    let mut matched = Vec::new();
    let mut unmatched = Vec::new();
    for line in p108_data.lines() {
        if line.trim().is_empty() {
            continue;
        }
        if let Some(t) = map.get(line) {
            matched.push((line.to_string(), t.clone()));
        } else {
            unmatched.push(line.to_string());
        }
    }

    println!("matched: {}, unmatched: {}", matched.len(), unmatched.len());
    println!("--- UNMATCHED (need new transliteration) ---");
    for u in &unmatched {
        println!("{}", u);
    }
}
