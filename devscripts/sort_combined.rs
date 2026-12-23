use std::fs;

fn main() {
    let data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/combined.txt").unwrap();
    let mut lines: Vec<&str> = data.lines().filter(|l| !l.trim().is_empty()).collect();
    lines.sort();
    let mut out = String::new();
    for (i, l) in lines.iter().enumerate() {
        out.push_str(&format!("{}. {}\n", i + 1, l));
    }
    fs::write("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/combined_sorted.md", out).unwrap();
    println!("total: {}", lines.len());
}
