use std::fs;

fn main() {
    let data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/pottri2_extracted.tsv").unwrap();
    let mut out = String::new();
    let mut last_book = String::new();
    let mut last_chapter = String::new();
    for line in data.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split('\t').collect();
        let book = parts[0];
        let chapter = parts[1];
        let id = parts.get(2).copied().unwrap_or("");
        let text = parts[3];
        if book != last_book {
            if !last_book.is_empty() {
                out.push('\n');
            }
            out.push_str(&format!("## {}\n\n", book));
            last_book = book.to_string();
            last_chapter = String::new();
        }
        if chapter != last_chapter {
            if book == last_book && !last_chapter.is_empty() {
                out.push('\n');
            }
            out.push_str(&format!("### {}\n\n", chapter));
            last_chapter = chapter.to_string();
        }
        if id.is_empty() {
            out.push_str(&format!("- {}\n", text));
        } else {
            out.push_str(&format!("- {}  ({})\n", text, id));
        }
    }
    fs::write("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/pottri2_body.md", out).unwrap();
    println!("done");
}
