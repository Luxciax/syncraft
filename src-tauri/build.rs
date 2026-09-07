use std::{env, fs, io, path::Path};

fn push_u16(buffer: &mut Vec<u8>, value: u16) {
    buffer.extend(value.to_le_bytes());
}

fn push_u32(buffer: &mut Vec<u8>, value: u32) {
    buffer.extend(value.to_le_bytes());
}

fn write_development_icon(path: &Path) -> io::Result<()> {
    const WIDTH: u32 = 32;
    const HEIGHT: u32 = 32;
    const HEADER_SIZE: u32 = 40;
    const XOR_SIZE: u32 = WIDTH * HEIGHT * 4;
    const MASK_ROW_SIZE: u32 = WIDTH.div_ceil(32) * 4;
    const MASK_SIZE: u32 = MASK_ROW_SIZE * HEIGHT;
    const IMAGE_SIZE: u32 = HEADER_SIZE + XOR_SIZE + MASK_SIZE;
    const IMAGE_OFFSET: u32 = 6 + 16;

    let mut icon = Vec::with_capacity((IMAGE_OFFSET + IMAGE_SIZE) as usize);

    // ICONDIR
    push_u16(&mut icon, 0);
    push_u16(&mut icon, 1);
    push_u16(&mut icon, 1);

    // ICONDIRENTRY
    icon.push(WIDTH as u8);
    icon.push(HEIGHT as u8);
    icon.push(0);
    icon.push(0);
    push_u16(&mut icon, 1);
    push_u16(&mut icon, 32);
    push_u32(&mut icon, IMAGE_SIZE);
    push_u32(&mut icon, IMAGE_OFFSET);

    // BITMAPINFOHEADER. ICO stores XOR + AND heights together.
    push_u32(&mut icon, HEADER_SIZE);
    push_u32(&mut icon, WIDTH);
    push_u32(&mut icon, HEIGHT * 2);
    push_u16(&mut icon, 1);
    push_u16(&mut icon, 32);
    push_u32(&mut icon, 0);
    push_u32(&mut icon, XOR_SIZE + MASK_SIZE);
    push_u32(&mut icon, 0);
    push_u32(&mut icon, 0);
    push_u32(&mut icon, 0);
    push_u32(&mut icon, 0);

    // 32-bit BGRA pixels, bottom-up. This is intentionally a simple development mark;
    // a repository icon at icons/icon.ico automatically replaces it.
    for stored_y in 0..HEIGHT {
        let y = HEIGHT - 1 - stored_y;
        for x in 0..WIDTH {
            let dx = x as f32 - 15.5;
            let dy = y as f32 - 15.5;
            let inside_circle = dx * dx + dy * dy <= 13.0 * 13.0;
            let upper_line = (11..=13).contains(&y) && (8..=23).contains(&x);
            let upper_arrow =
                (21..=24).contains(&x) && ((y as i32 - 12).unsigned_abs() == 24 - x || y == 12);
            let lower_line = (18..=20).contains(&y) && (8..=23).contains(&x);
            let lower_arrow =
                (7..=10).contains(&x) && ((y as i32 - 19).unsigned_abs() == x - 7 || y == 19);
            let white = upper_line || upper_arrow || lower_line || lower_arrow;

            let (b, g, r, a) = if white {
                (255, 255, 255, 255)
            } else if inside_circle {
                (22, 24, 24, 255)
            } else {
                (0, 0, 0, 0)
            };
            icon.extend([b, g, r, a]);
        }
    }

    // Fully transparent AND mask; alpha from the 32-bit bitmap controls transparency.
    icon.resize((IMAGE_OFFSET + IMAGE_SIZE) as usize, 0);
    fs::write(path, icon)
}

fn main() {
    let manifest_dir = std::path::PathBuf::from(
        env::var_os("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR missing"),
    );
    let repository_icon = manifest_dir.join("icons/icon.ico");
    if !repository_icon.exists() {
        fs::create_dir_all(repository_icon.parent().expect("icon parent missing"))
            .expect("failed to create icon directory");
        write_development_icon(&repository_icon).expect("failed to generate development icon");
    }

    let windows = tauri_build::WindowsAttributes::new().window_icon_path(repository_icon);
    let attributes = tauri_build::Attributes::new().windows_attributes(windows);
    tauri_build::try_build(attributes).expect("failed to run Tauri build script");
}
