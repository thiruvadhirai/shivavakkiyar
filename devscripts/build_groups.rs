use std::fs;

fn main() {
    let data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/pottri_rows.tsv").unwrap();
    let rows: Vec<Vec<&str>> = data
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.split('\t').collect())
        .collect();
    assert_eq!(rows.len(), 305, "expected 305 rows, got {}", rows.len());

    let mut out = String::new();
    for chunk in rows.chunks(10) {
        out.push_str("<div class=\"pottri-print-group\" markdown=\"1\">\n\n");
        out.push_str("| Tamil | Transliteration |\n");
        out.push_str("|-------|----------------|\n");
        for r in chunk {
            let n = r[0];
            let tamil = r[1];
            let translit = r[2];
            out.push_str(&format!(
                "| {}. {} | <span class=\"translit-l10b\">{}. {}</span> |\n",
                n, tamil, n, translit
            ));
        }
        out.push_str("\n</div>\n\n");
    }
    fs::write(
        "/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/groups.md",
        out,
    )
    .unwrap();
    println!("chunks: {}", (rows.len() + 9) / 10);
    println!("last chunk size: {}", rows.len() % 10);
}
