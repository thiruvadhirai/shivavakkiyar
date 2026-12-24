//! ```cargo
//! [dependencies]
//! qrcode = "0.14"
//! image = "0.25"
//! ```

use qrcode::QrCode;
use qrcode::render::svg;
use image::Luma;

fn main() {
    let url = "https://www.saivam.cloud/thiruvathirai/";
    let code = QrCode::new(url).unwrap();

    let png_image = code.render::<Luma<u8>>().min_dimensions(512, 512).build();
    png_image.save("/home/claudev/apps/shivavakkiyar/test-results/thiruvathirai-qr.png").unwrap();

    let svg_image = code.render::<svg::Color>().min_dimensions(512, 512).build();
    std::fs::write("/home/claudev/apps/shivavakkiyar/test-results/thiruvathirai-qr.svg", svg_image).unwrap();

    println!("QR codes written.");
}
