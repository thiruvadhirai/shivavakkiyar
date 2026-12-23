use std::fs;

fn main() {
    let data = fs::read_to_string("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/rows.tsv").unwrap();
    let rows: Vec<(&str, &str)> = data
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let mut parts = l.splitn(2, '\t');
            (parts.next().unwrap(), parts.next().unwrap())
        })
        .collect();

    let mut out = String::new();
    out.push_str("<table class=\"pottri-table\">\n");
    out.push_str("<thead>\n<tr><th>Tamil</th><th>Transliteration</th></tr>\n</thead>\n");

    for (i, chunk) in rows.chunks(10).enumerate() {
        out.push_str(&format!("<tbody class=\"pottri-print-group\">\n"));
        for (tamil, translit) in chunk {
            out.push_str(&format!("<tr><td>{}</td><td>{}</td></tr>\n", tamil, translit));
        }
        out.push_str("</tbody>\n");
        let _ = i;
    }
    out.push_str("</table>\n");

    fs::write("/tmp/claude-1001/-home-claudev-apps-shivavakkiyar/2c70f968-7875-401a-9f93-d0aedf2e112b/scratchpad/new_table.html", &out).unwrap();
    println!("rows: {}, groups: {}", rows.len(), (rows.len() + 9) / 10);
}
