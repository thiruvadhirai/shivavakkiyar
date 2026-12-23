use std::collections::HashMap;
use std::fs;

fn strip_span_and_num(s: &str) -> String {
    // input like: <span class="translit-l10b">12. Attikku aruḷiya aracē pōṟṟi</span>
    let inner = s
        .trim_start_matches("<span class=\"translit-l10b\">")
        .trim_end_matches("</span>");
    let inner = inner.trim();
    // strip leading "N. "
    if let Some(pos) = inner.find(". ") {
        let (num_part, rest) = inner.split_at(pos);
        if num_part.chars().all(|c| c.is_ascii_digit()) {
            return rest[2..].to_string();
        }
    }
    inner.to_string()
}

fn main() {
    let pairs_data = fs::read_to_string("devscripts/data/pottri_pairs.tsv").unwrap();
    let mut existing: HashMap<String, String> = HashMap::new();
    for line in pairs_data.lines() {
        let mut parts = line.splitn(2, '\t');
        let tamil = parts.next().unwrap().to_string();
        let translit_raw = parts.next().unwrap();
        existing.insert(tamil, strip_span_and_num(translit_raw));
    }

    let new_data = fs::read_to_string("devscripts/data/new_translits.tsv").unwrap();
    for line in new_data.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, '\t');
        let tamil = parts.next().unwrap().to_string();
        let translit = parts.next().unwrap().trim().to_string();
        existing.insert(tamil, translit);
    }

    let p108 = fs::read_to_string("devscripts/data/p108_dedup.txt").unwrap();
    let mut rows: Vec<(String, String)> = Vec::new();
    let mut missing: Vec<String> = Vec::new();
    for line in p108.lines() {
        if line.trim().is_empty() {
            continue;
        }
        match existing.get(line) {
            Some(t) => rows.push((line.to_string(), t.clone())),
            None => missing.push(line.to_string()),
        }
    }

    if !missing.is_empty() {
        eprintln!("MISSING TRANSLITERATIONS for:");
        for m in &missing {
            eprintln!("  {}", m);
        }
        std::process::exit(1);
    }

    rows.sort_by(|a, b| a.0.cmp(&b.0));

    let mut out = String::new();
    out.push_str("<div class=\"pottri-table\" markdown=\"1\">\n\n");
    out.push_str("| Tamil | Transliteration |\n");
    out.push_str("|-------|----------------|\n");
    for (i, (tamil, translit)) in rows.iter().enumerate() {
        let n = i + 1;
        out.push_str(&format!(
            "| {}. {} | <span class=\"translit-l10b\">{}. {}</span> |\n",
            n, tamil, n, translit
        ));
    }
    out.push_str("\n</div>\n");

    fs::write("devscripts/data/table_108.md", &out).unwrap();
    println!("rows: {}", rows.len());
}
