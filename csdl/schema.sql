-- =====================================================================================
-- Quán Âm Dương: cơ sở dữ liệu game (MySQL 8 / MariaDB 10.6+, InnoDB, utf8mb4)
-- Phiên bản 1.1 (14/12/2026): 2 bảng đơn vị, nhiều cỡ gói, mã lô theo ngày, giỏ hàng, khuyến mãi theo độ tươi. Bốn khối:
--   A. Danh mục và nguyên liệu    B. Siêu thị, gói hàng, kho tủ
--   C. Món ăn, địa điểm, nhân vật  D. Vận hành game: mẻ nấu, khách, bán, tổng kết
-- Quy ước: khóa chính id (BIGINT tự tăng) trừ bảng nối (khóa ghép); mã nghiệp vụ là cột code UNIQUE;
-- ngày trong game là số ngày (game_day, bắt đầu 1); giờ trong game là số thập phân (18.5 = 18:30, 26 = 2:00 hôm sau);
-- tiền là DECIMAL(14,2) theo đơn vị của cột currency_id; khối lượng gam (ml với chất lỏng).
-- Cột tên dùng làm khóa duy nhất để COLLATE utf8mb4_bin: tiếng Việt khác dấu là khác chữ (bó / bộ).
-- Dữ liệu mẫu ở cuối tệp là dữ liệu danh mục thật của game (14 danh mục, 4 nơi cất...), không có dữ liệu cá nhân.
-- =====================================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------------ A. Danh mục và nguyên liệu
CREATE TABLE category (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          CHAR(2)       NOT NULL COMMENT 'Tiền tố mã hàng: TH, HS, RL...',
  name          VARCHAR(60)   NOT NULL COMMENT 'Thịt, Hải sản - Cá, Rau lá...',
  sort_order    SMALLINT      NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_category_code (code),
  UNIQUE KEY uq_category_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='14 danh mục nguyên liệu';

CREATE TABLE subcategory (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  category_id   SMALLINT UNSIGNED NOT NULL,
  name          VARCHAR(60)   COLLATE utf8mb4_bin NOT NULL COMMENT 'Heo, Bò, Gia cầm, Nội tạng...',
  PRIMARY KEY (id),
  UNIQUE KEY uq_subcategory (category_id, name),
  CONSTRAINT fk_subcategory_category FOREIGN KEY (category_id) REFERENCES category (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Nhóm con trong danh mục';

CREATE TABLE cook_group (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(60)   COLLATE utf8mb4_bin NOT NULL COMMENT 'Thịt heo, Thịt gà, Rau lá... (sheet Nhóm nấu)',
  rho           DECIMAL(7,1)  NOT NULL COMMENT 'kg/m3',
  cp            DECIMAL(7,1)  NOT NULL COMMENT 'J/kg.K',
  k             DECIMAL(5,3)  NOT NULL COMMENT 'W/m.K',
  t_done        DECIMAL(5,1)  NULL     COMMENT '°C chín cảm quan',
  t_safe        DECIMAL(5,1)  NULL     COMMENT '°C an toàn (USDA FSIS)',
  hold_safe_min DECIMAL(5,1)  NULL     COMMENT 'phút giữ ở t_safe',
  PRIMARY KEY (id),
  UNIQUE KEY uq_cook_group (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tính chất nhiệt, an toàn theo nhóm nấu';

CREATE TABLE freshness_group (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(60)   COLLATE utf8mb4_bin NOT NULL COMMENT 'Thịt tươi, Rau lá, Đồ khô... (sheet Độ tươi)',
  beta          DECIMAL(4,2)  NOT NULL COMMENT 'Số mũ: F = 100 x 0,4^(A^beta)',
  freeze_cap    DECIMAL(5,1)  NOT NULL DEFAULT 100 COMMENT 'Độ tươi tối đa sau khi đông',
  perishable    BOOLEAN       NOT NULL DEFAULT FALSE COMMENT 'Đồ dễ hỏng: tính giờ ngoài tủ (USDA 2 giờ)',
  PRIMARY KEY (id),
  UNIQUE KEY uq_freshness_group (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE primary_unit (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(12)   COLLATE utf8mb4_bin NOT NULL COMMENT 'khay, hop, bo, chai, con... (sheet Đơn vị sơ cấp)',
  name          VARCHAR(40)   COLLATE utf8mb4_bin NOT NULL,
  description   VARCHAR(120)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_primary_unit (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Đơn vị sơ cấp: đơn vị bán, mỗi đơn vị là một gói có mã, NSX, HSD';

CREATE TABLE secondary_unit (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(12)   COLLATE utf8mb4_bin NOT NULL COMMENT 'g, ml, qua, la (sheet Đơn vị thứ cấp)',
  name          VARCHAR(40)   COLLATE utf8mb4_bin NOT NULL,
  measure       ENUM('khoi_luong','the_tich','dem') NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_secondary_unit (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Đơn vị thứ cấp: lượng lấy ra khi nấu';

CREATE TABLE ingredient (
  id                  INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  code                VARCHAR(8)    NOT NULL COMMENT 'Mã hàng: TH001...',
  name                VARCHAR(80)   COLLATE utf8mb4_bin NOT NULL COMMENT 'Phân biệt dấu khi so trùng',
  subcategory_id      INT UNSIGNED  NOT NULL,
  cook_group_id       SMALLINT UNSIGNED NULL,
  freshness_group_id  SMALLINT UNSIGNED NOT NULL,
  use_unit_id         SMALLINT UNSIGNED NOT NULL COMMENT 'Đơn vị thứ cấp dùng khi nấu (g, ml, quả)',
  avg_piece_g         DECIMAL(9,2)  NULL COMMENT 'Khối lượng một đơn vị dùng (quả trứng 55 g)',
  min_piece_g         DECIMAL(9,2)  NULL,
  max_piece_g         DECIMAL(9,2)  NULL,
  thickness_mm        DECIMAL(6,1)  NULL COMMENT 'Độ dày miếng / gói (dẫn nhiệt, đông lạnh)',
  edible_ratio        DECIMAL(4,3)  NOT NULL DEFAULT 1 COMMENT 'Tỷ lệ ăn được sau sơ chế',
  water_frac          DECIMAL(4,3)  NOT NULL DEFAULT 0 COMMENT 'Tỷ lệ nước đông được',
  is_liquid           BOOLEAN       NOT NULL DEFAULT FALSE,
  rarity              TINYINT UNSIGNED NOT NULL DEFAULT 1,
  base_price_per_g    DECIMAL(12,4) NOT NULL COMMENT 'Giá chuẩn (VND/g)',
  PRIMARY KEY (id),
  UNIQUE KEY uq_ingredient_code (code),
  UNIQUE KEY uq_ingredient_name (name),
  KEY ix_ingredient_sub (subcategory_id),
  CONSTRAINT ck_ingredient_rarity CHECK (rarity BETWEEN 1 AND 5),
  CONSTRAINT ck_ingredient_ratio CHECK (edible_ratio > 0 AND edible_ratio <= 1 AND water_frac BETWEEN 0 AND 1),
  CONSTRAINT fk_ingredient_sub FOREIGN KEY (subcategory_id) REFERENCES subcategory (id),
  CONSTRAINT fk_ingredient_cook FOREIGN KEY (cook_group_id) REFERENCES cook_group (id),
  CONSTRAINT fk_ingredient_fresh FOREIGN KEY (freshness_group_id) REFERENCES freshness_group (id),
  CONSTRAINT fk_ingredient_unit FOREIGN KEY (use_unit_id) REFERENCES secondary_unit (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='256 nguyên liệu';

-- ------------------------------------------------------------------ B. Nơi cất, siêu thị, gói hàng
CREATE TABLE storage_type (
  id            TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(8)    NOT NULL COMMENT 'tui, ngoai, kho, mat, dong, nuoc',
  name          VARCHAR(40)   NOT NULL,
  temp_c        DECIMAL(5,1)  NULL COMMENT 'NULL = theo nhiệt độ ngoài trời',
  h_w_m2k       DECIMAL(6,1)  NOT NULL COMMENT 'Trao đổi nhiệt bề mặt',
  is_cold       BOOLEAN       NOT NULL COMMENT 'Không tính giờ vùng nguy hiểm',
  PRIMARY KEY (id),
  UNIQUE KEY uq_storage_type (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Bàn bếp, tủ khô, ngăn mát, ngăn đông, thau ngâm nước, túi';

CREATE TABLE ingredient_shelf_life (
  ingredient_id   INT UNSIGNED     NOT NULL,
  storage_type_id TINYINT UNSIGNED NOT NULL,
  shelf_days      DECIMAL(8,2)     NOT NULL COMMENT 'Hạn (ngày) khi cất ở nơi này: L_z trong công thức A += giờ/(24 L_z)',
  source_note     VARCHAR(255)     NULL,
  PRIMARY KEY (ingredient_id, storage_type_id),
  CONSTRAINT ck_shelf_pos CHECK (shelf_days > 0),
  CONSTRAINT fk_shelf_ing FOREIGN KEY (ingredient_id) REFERENCES ingredient (id) ON DELETE CASCADE,
  CONSTRAINT fk_shelf_storage FOREIGN KEY (storage_type_id) REFERENCES storage_type (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Mỗi nguyên liệu một hạn ở mỗi nơi cất';

CREATE TABLE region (
  id            SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(60)   NOT NULL COMMENT 'Miền Bắc, Miền Trung, Miền Nam, Hoa...',
  PRIMARY KEY (id),
  UNIQUE KEY uq_region (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE location (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  code          VARCHAR(16)   NOT NULL,
  name          VARCHAR(80)   NOT NULL COMMENT 'Địa điểm mở quán: phố cổ, bến sông, nghĩa địa cũ...',
  region_id     SMALLINT UNSIGNED NOT NULL,
  description   TEXT          NULL,
  unlock_level  SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  rent_per_day  DECIMAL(14,2) NOT NULL DEFAULT 0,
  sell_open_h   DECIMAL(4,2)  NOT NULL DEFAULT 18,
  sell_close_h  DECIMAL(4,2)  NOT NULL DEFAULT 26,
  map_x         SMALLINT      NULL,
  map_y         SMALLINT      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_location_code (code),
  CONSTRAINT ck_location_hours CHECK (sell_close_h > sell_open_h),
  CONSTRAINT fk_location_region FOREIGN KEY (region_id) REFERENCES region (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Địa điểm bán';

CREATE TABLE store (
  id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  location_id       INT UNSIGNED  NOT NULL,
  name              VARCHAR(80)   NOT NULL,
  store_kind        ENUM('sieu_thi','cho') NOT NULL DEFAULT 'sieu_thi',
  open_h            DECIMAL(4,2)  NOT NULL DEFAULT 6,
  close_h           DECIMAL(4,2)  NOT NULL DEFAULT 21.5,
  trip_hours        DECIMAL(4,2)  NOT NULL DEFAULT 0.25 COMMENT 'Đi từ quán tới nơi này (mỗi chiều)',
  PRIMARY KEY (id),
  KEY ix_store_location (location_id),
  CONSTRAINT ck_store_hours CHECK (close_h > open_h),
  CONSTRAINT fk_store_location FOREIGN KEY (location_id) REFERENCES location (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Siêu thị / chợ gần mỗi địa điểm';

CREATE TABLE product (
  id                  INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  sku                 VARCHAR(20)   NOT NULL COMMENT 'Mã hàng: TH-001-KHAY300 (sheet Quy cách đóng gói)',
  ingredient_id       INT UNSIGNED  NOT NULL,
  primary_unit_id     SMALLINT UNSIGNED NOT NULL COMMENT 'khay, hộp, bó...',
  secondary_unit_id   SMALLINT UNSIGNED NOT NULL COMMENT 'g, ml, quả, lá',
  secondary_per_primary DECIMAL(10,2) NOT NULL COMMENT '300 (g mỗi khay), 10 (quả mỗi hộp)',
  pack_g              DECIMAL(10,2) NOT NULL COMMENT 'Khối lượng một đơn vị sơ cấp',
  label_storage_id    TINYINT UNSIGNED NOT NULL COMMENT 'Nơi bảo quản ghi trên nhãn',
  label_shelf_days    SMALLINT UNSIGNED NOT NULL COMMENT 'HSD = NSX + số ngày này, tính cho cả đơn vị sơ cấp',
  shelf_share         DECIMAL(4,3)  NOT NULL DEFAULT 1 COMMENT 'Tỷ phần hàng của cỡ gói này trên kệ',
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_sku (sku),
  KEY ix_product_ing (ingredient_id),
  CONSTRAINT ck_product_pack CHECK (pack_g > 0 AND secondary_per_primary > 0),
  CONSTRAINT fk_product_ing FOREIGN KEY (ingredient_id) REFERENCES ingredient (id),
  CONSTRAINT fk_product_unit1 FOREIGN KEY (primary_unit_id) REFERENCES primary_unit (id),
  CONSTRAINT fk_product_unit2 FOREIGN KEY (secondary_unit_id) REFERENCES secondary_unit (id),
  CONSTRAINT fk_product_label FOREIGN KEY (label_storage_id) REFERENCES storage_type (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Quy cách đóng gói: một nguyên liệu có thể có nhiều cỡ (khay 200/300/500 g)';

CREATE TABLE promotion_rule (
  id              SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(60)   NOT NULL,
  fresh_below     DECIMAL(5,2)  NOT NULL COMMENT 'Áp dụng khi độ tươi của lô dưới mức này',
  price_factor    DECIMAL(4,3)  NOT NULL COMMENT '0,8 = giảm 20 %',
  PRIMARY KEY (id),
  CONSTRAINT ck_promo CHECK (price_factor > 0 AND price_factor <= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Khuyến mãi theo độ tươi (mức thấp nhất mà lô đạt được thì áp dụng)';

CREATE TABLE store_product (
  store_id          INT UNSIGNED  NOT NULL,
  product_id        INT UNSIGNED  NOT NULL,
  daily_stock_units DECIMAL(10,1) NOT NULL COMMENT 'Số gói nhập mỗi ngày',
  price_sigma       DECIMAL(5,3)  NOT NULL DEFAULT 0.05 COMMENT 'Dao động giá theo ngày',
  PRIMARY KEY (store_id, product_id),
  CONSTRAINT fk_sp_store FOREIGN KEY (store_id) REFERENCES store (id) ON DELETE CASCADE,
  CONSTRAINT fk_sp_product FOREIGN KEY (product_id) REFERENCES product (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Siêu thị nào bán hàng nào';

-- ------------------------------------------------------------------ C. Món ăn, nhân vật
CREATE TABLE dish (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  code          VARCHAR(8)    NOT NULL COMMENT 'M01...',
  name          VARCHAR(80)   NOT NULL,
  dish_group    VARCHAR(40)   NOT NULL COMMENT 'Cháo, Kho / Rim, Phở / Bún...',
  cook_method   VARCHAR(40)   NOT NULL,
  meal_role     VARCHAR(40)   NOT NULL COMMENT 'Món mặn ăn cơm, Nền tinh bột, Canh...',
  audience      ENUM('nguoi','ma','ca_hai') NOT NULL DEFAULT 'nguoi',
  needs_base    BOOLEAN       NOT NULL DEFAULT FALSE COMMENT 'Ăn kèm cơm',
  difficulty    TINYINT UNSIGNED NOT NULL DEFAULT 1,
  base_portions SMALLINT UNSIGNED NOT NULL DEFAULT 10 COMMENT 'Số phần của nồi chuẩn; số phần thật = nồi chuẩn × tỷ lệ nhỏ nhất của nguyên liệu cốt lõi',
  pot_min_factor DECIMAL(4,2) NOT NULL DEFAULT 0.5 COMMENT 'Cỡ nồi nhỏ nhất (× nồi chuẩn) còn nấu đúng kỹ thuật (sheet Cỡ nồi)',
  pot_max_factor DECIMAL(4,2) NOT NULL DEFAULT 1.5 COMMENT 'Cỡ nồi lớn nhất; nhiều hơn thì chia nồi',
  ref_price     DECIMAL(14,2) NOT NULL COMMENT 'Giá khách quen',
  PRIMARY KEY (id),
  UNIQUE KEY uq_dish_code (code),
  CONSTRAINT ck_dish_diff CHECK (difficulty BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='34 món';

CREATE TABLE dish_ingredient (
  dish_id       INT UNSIGNED  NOT NULL,
  ingredient_id INT UNSIGNED  NOT NULL,
  qty_g         DECIMAL(10,2) NOT NULL COMMENT 'Cho một mẻ chuẩn',
  role          VARCHAR(40)   NOT NULL COMMENT 'Đạm chính, Nền, Gia vị, Rau thơm...',
  importance    TINYINT UNSIGNED NOT NULL DEFAULT 5,
  PRIMARY KEY (dish_id, ingredient_id),
  KEY ix_di_ing (ingredient_id),
  CONSTRAINT fk_di_dish FOREIGN KEY (dish_id) REFERENCES dish (id) ON DELETE CASCADE,
  CONSTRAINT fk_di_ing FOREIGN KEY (ingredient_id) REFERENCES ingredient (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Công thức (định lượng)';

CREATE TABLE recipe_step (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  dish_id       INT UNSIGNED  NOT NULL,
  step_no       SMALLINT UNSIGNED NOT NULL,
  action        VARCHAR(20)   NOT NULL COMMENT 'take, cut, pot, heat, add, simmer, season, serve...',
  ingredient_id INT UNSIGNED  NULL,
  qty           DECIMAL(10,2) NULL,
  params        JSON          NULL COMMENT 'Lửa, phút, nồi, kiểu cắt...',
  PRIMARY KEY (id),
  UNIQUE KEY uq_step (dish_id, step_no),
  CONSTRAINT fk_step_dish FOREIGN KEY (dish_id) REFERENCES dish (id) ON DELETE CASCADE,
  CONSTRAINT fk_step_ing FOREIGN KEY (ingredient_id) REFERENCES ingredient (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Kịch bản chuẩn';

CREATE TABLE location_dish (
  location_id   INT UNSIGNED  NOT NULL,
  dish_id       INT UNSIGNED  NOT NULL,
  is_signature  BOOLEAN       NOT NULL DEFAULT TRUE COMMENT 'Món đặc trưng của khu vực',
  demand_factor DECIMAL(4,2)  NOT NULL DEFAULT 1.2 COMMENT 'Khách vùng này thích món này hơn',
  PRIMARY KEY (location_id, dish_id),
  KEY ix_ld_dish (dish_id),
  CONSTRAINT fk_ld_location FOREIGN KEY (location_id) REFERENCES location (id) ON DELETE CASCADE,
  CONSTRAINT fk_ld_dish FOREIGN KEY (dish_id) REFERENCES dish (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Địa điểm n-n món đặc trưng';

CREATE TABLE currency (
  id            TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(8)    NOT NULL COMMENT 'VND, AMTE',
  name          VARCHAR(40)   NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_currency (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE character_type (
  id            TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(16)   NOT NULL COMMENT 'nguoi, ma, (sau này: yeu, than...)',
  name          VARCHAR(40)   NOT NULL,
  currency_id   TINYINT UNSIGNED NOT NULL COMMENT 'Tiền khách loại này trả',
  patience_min  DECIMAL(5,1)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_character_type (code),
  CONSTRAINT fk_ct_currency FOREIGN KEY (currency_id) REFERENCES currency (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE asset (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  kind          ENUM('sprite','portrait','icon','sound','animation') NOT NULL,
  path          VARCHAR(255)  NOT NULL,
  width_px      SMALLINT UNSIGNED NULL,
  height_px     SMALLINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_asset_path (path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tạo hình, âm thanh';

CREATE TABLE game_character (
  id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  code              VARCHAR(16)   NOT NULL,
  location_id       INT UNSIGNED  NOT NULL COMMENT 'Mỗi địa điểm có nhân vật riêng',
  character_type_id TINYINT UNSIGNED NOT NULL,
  name              VARCHAR(80)   NOT NULL,
  gender            ENUM('nam','nu','khac') NOT NULL,
  age_look          VARCHAR(30)   NULL COMMENT 'Trẻ, trung niên, già, không rõ',
  sprite_id         INT UNSIGNED  NULL COMMENT 'Tạo hình trong quán',
  portrait_id       INT UNSIGNED  NULL COMMENT 'Ảnh chân dung khi trò chuyện',
  personality       VARCHAR(255)  NULL,
  backstory         TEXT          NULL,
  arrive_from_h     DECIMAL(4,2)  NULL,
  arrive_to_h       DECIMAL(4,2)  NULL,
  visit_prob        DECIMAL(4,3)  NOT NULL DEFAULT 0.3 COMMENT 'Khả năng ghé mỗi đêm',
  wtp_factor        DECIMAL(4,2)  NOT NULL DEFAULT 1 COMMENT 'Mức sẵn sàng trả so với trung bình',
  spicy_pref        DECIMAL(4,2)  NOT NULL DEFAULT 0,
  unlock_rep        DECIMAL(4,2)  NOT NULL DEFAULT 0 COMMENT 'Danh tiếng cần để xuất hiện',
  PRIMARY KEY (id),
  UNIQUE KEY uq_character_code (code),
  KEY ix_char_location (location_id),
  CONSTRAINT ck_char_prob CHECK (visit_prob BETWEEN 0 AND 1),
  CONSTRAINT fk_char_location FOREIGN KEY (location_id) REFERENCES location (id),
  CONSTRAINT fk_char_type FOREIGN KEY (character_type_id) REFERENCES character_type (id),
  CONSTRAINT fk_char_sprite FOREIGN KEY (sprite_id) REFERENCES asset (id),
  CONSTRAINT fk_char_portrait FOREIGN KEY (portrait_id) REFERENCES asset (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Nhân vật (khách quen người và ma)';

CREATE TABLE character_dish_pref (
  character_id  INT UNSIGNED  NOT NULL,
  dish_id       INT UNSIGNED  NOT NULL,
  weight        DECIMAL(4,2)  NOT NULL COMMENT '>1 thích, <1 ghét',
  note          VARCHAR(255)  NULL COMMENT 'Lý do trong cốt truyện',
  PRIMARY KEY (character_id, dish_id),
  CONSTRAINT fk_cdp_char FOREIGN KEY (character_id) REFERENCES game_character (id) ON DELETE CASCADE,
  CONSTRAINT fk_cdp_dish FOREIGN KEY (dish_id) REFERENCES dish (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------------ D. Vận hành game
CREATE TABLE player (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  device_uid    VARCHAR(64)   NOT NULL COMMENT 'Mã thiết bị / tài khoản; không lưu thông tin cá nhân',
  display_name  VARCHAR(40)   NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_player_device (device_uid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE game (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  player_id     BIGINT UNSIGNED NOT NULL,
  location_id   INT UNSIGNED  NOT NULL COMMENT 'Quán đang mở ở đâu',
  seed          INT UNSIGNED  NOT NULL,
  version       SMALLINT UNSIGNED NOT NULL DEFAULT 8,
  game_day      INT UNSIGNED  NOT NULL DEFAULT 1,
  game_hour     DECIMAL(5,2)  NOT NULL DEFAULT 6,
  phase         ENUM('day','sell','close','summary') NOT NULL DEFAULT 'day',
  at_store_id   INT UNSIGNED  NULL COMMENT 'NULL = ở quán; khác NULL = đang ở siêu thị này',
  cash          DECIMAL(14,2) NOT NULL,
  am_te         DECIMAL(14,2) NOT NULL DEFAULT 0,
  rep_human     DECIMAL(4,3)  NOT NULL DEFAULT 1,
  rep_ghost     DECIMAL(4,3)  NOT NULL DEFAULT 1,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_game_player (player_id),
  CONSTRAINT fk_game_player FOREIGN KEY (player_id) REFERENCES player (id) ON DELETE CASCADE,
  CONSTRAINT fk_game_location FOREIGN KEY (location_id) REFERENCES location (id),
  CONSTRAINT fk_game_store FOREIGN KEY (at_store_id) REFERENCES store (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Một lượt chơi (tệp lưu)';

CREATE TABLE game_storage (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id         BIGINT UNSIGNED NOT NULL,
  storage_type_id TINYINT UNSIGNED NOT NULL,
  capacity_l      DECIMAL(8,1)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_game_storage (game_id, storage_type_id),
  CONSTRAINT fk_gs_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_gs_type FOREIGN KEY (storage_type_id) REFERENCES storage_type (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tủ của quán (nâng cấp được)';

CREATE TABLE shelf_lot (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id       BIGINT UNSIGNED NOT NULL,
  store_id      INT UNSIGNED  NOT NULL,
  product_id    INT UNSIGNED  NOT NULL,
  lot_code      CHAR(12)      NOT NULL COMMENT 'Tiền tố danh mục 4 chữ + ngày lên kệ 8 số: THIT00000300',
  game_day      INT UNSIGNED  NOT NULL COMMENT 'Ngày bày bán',
  mfg_day       INT           NOT NULL COMMENT 'NSX (có thể âm: trước ngày 1)',
  exp_day       INT           NOT NULL COMMENT 'HSD',
  price_factor  DECIMAL(6,4)  NOT NULL COMMENT 'e^x của ngày',
  units_open    DECIMAL(10,1) NOT NULL,
  units_bought  INT UNSIGNED  NOT NULL DEFAULT 0 COMMENT 'Người chơi đã mua (đơn vị sơ cấp)',
  promotion_id  SMALLINT UNSIGNED NULL COMMENT 'Khuyến mãi đang áp dụng (theo độ tươi)',
  PRIMARY KEY (id),
  UNIQUE KEY uq_shelf_lot (game_id, store_id, product_id, game_day, mfg_day),
  CONSTRAINT ck_shelf_dates CHECK (exp_day >= mfg_day),
  CONSTRAINT fk_sl_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_sl_store FOREIGN KEY (store_id) REFERENCES store (id),
  CONSTRAINT fk_sl_product FOREIGN KEY (product_id) REFERENCES product (id),
  CONSTRAINT fk_sl_promo FOREIGN KEY (promotion_id) REFERENCES promotion_rule (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Lô hàng trên kệ theo cỡ gói và NSX, mỗi ngày';

CREATE TABLE cart_item (
  game_id       BIGINT UNSIGNED NOT NULL,
  shelf_lot_id  BIGINT UNSIGNED NOT NULL,
  units         INT UNSIGNED  NOT NULL COMMENT 'Số đơn vị sơ cấp trong giỏ',
  unit_price    DECIMAL(14,2) NOT NULL COMMENT 'Giá sau khuyến mãi lúc bỏ vào giỏ',
  added_hour    DECIMAL(5,2)  NOT NULL,
  PRIMARY KEY (game_id, shelf_lot_id),
  CONSTRAINT ck_cart_units CHECK (units > 0),
  CONSTRAINT fk_cart_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_lot FOREIGN KEY (shelf_lot_id) REFERENCES shelf_lot (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Giỏ hàng chưa thanh toán (tổng giỏ không vượt game.cash: kiểm ở tầng ứng dụng)';

CREATE TABLE package (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id         BIGINT UNSIGNED NOT NULL,
  code            VARCHAR(24)   NOT NULL COMMENT 'Mã gói: mã lô - số mặt hàng - số thứ tự (THIT00000300-001-0002)',
  product_id      INT UNSIGNED  NOT NULL,
  shelf_lot_id    BIGINT UNSIGNED NULL COMMENT 'Mua từ lô nào (NULL: đồ có sẵn)',
  game_storage_id BIGINT UNSIGNED NULL COMMENT 'Đang ở tủ nào; NULL = trong túi',
  mfg_day         INT           NOT NULL,
  exp_day         INT           NOT NULL,
  bought_day      INT UNSIGNED  NOT NULL,
  grams_initial   DECIMAL(10,2) NOT NULL,
  grams_left      DECIMAL(10,2) NOT NULL COMMENT 'Còn lại; theo đơn vị thứ cấp = grams_left / (pack_g / secondary_per_primary)',
  is_opened       BOOLEAN       NOT NULL DEFAULT FALSE COMMENT 'Đã lấy một phần',
  cost            DECIMAL(14,2) NOT NULL COMMENT 'Giá đã trả (sau khuyến mãi)',
  share_used      DECIMAL(8,5)  NOT NULL DEFAULT 0 COMMENT 'A: phần hạn đã dùng',
  ice_frac        DECIMAL(5,4)  NOT NULL DEFAULT 0 COMMENT 'Tỷ lệ băng 0-1',
  core_temp_c     DECIMAL(5,1)  NOT NULL,
  freeze_cycles   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  hours_out       DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT 'Giờ ngoài tủ lạnh (USDA)',
  status          ENUM('active','used_up','discarded') NOT NULL DEFAULT 'active',
  PRIMARY KEY (id),
  UNIQUE KEY uq_package_code (game_id, code),
  KEY ix_package_storage (game_storage_id, status),
  CONSTRAINT ck_package_grams CHECK (grams_left >= 0 AND grams_left <= grams_initial),
  CONSTRAINT ck_package_ice CHECK (ice_frac BETWEEN 0 AND 1),
  CONSTRAINT fk_pkg_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_pkg_product FOREIGN KEY (product_id) REFERENCES product (id),
  CONSTRAINT fk_pkg_lot FOREIGN KEY (shelf_lot_id) REFERENCES shelf_lot (id),
  CONSTRAINT fk_pkg_storage FOREIGN KEY (game_storage_id) REFERENCES game_storage (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Gói hàng người chơi đang có';

CREATE TABLE package_move (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  package_id        BIGINT UNSIGNED NOT NULL,
  game_day          INT UNSIGNED  NOT NULL,
  game_hour         DECIMAL(5,2)  NOT NULL,
  from_storage_id   BIGINT UNSIGNED NULL,
  to_storage_id     BIGINT UNSIGNED NULL,
  reason            ENUM('mua','cat','chuyen','ra_dong_vi_song','dung_nau','bo') NOT NULL,
  grams             DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_move_pkg (package_id),
  CONSTRAINT fk_move_pkg FOREIGN KEY (package_id) REFERENCES package (id) ON DELETE CASCADE,
  CONSTRAINT fk_move_from FOREIGN KEY (from_storage_id) REFERENCES game_storage (id),
  CONSTRAINT fk_move_to FOREIGN KEY (to_storage_id) REFERENCES game_storage (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Nhật ký xuất nhập kho';

CREATE TABLE batch (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id       BIGINT UNSIGNED NOT NULL,
  dish_id       INT UNSIGNED  NOT NULL,
  game_day      INT UNSIGNED  NOT NULL,
  start_h       DECIMAL(5,2)  NOT NULL,
  ready_h       DECIMAL(5,2)  NOT NULL,
  portions      SMALLINT UNSIGNED NOT NULL,
  portions_left SMALLINT UNSIGNED NOT NULL,
  score         DECIMAL(5,2)  NOT NULL,
  cost          DECIMAL(14,2) NOT NULL,
  risk          DECIMAL(5,4)  NOT NULL DEFAULT 0 COMMENT 'Khả năng ngộ độc mỗi phần',
  price         DECIMAL(14,2) NOT NULL,
  reheated      BOOLEAN       NOT NULL DEFAULT FALSE,
  storage_id    BIGINT UNSIGNED NULL COMMENT 'Món thừa đang cất ở đâu (NULL: trên quầy)',
  PRIMARY KEY (id),
  KEY ix_batch_game_day (game_id, game_day),
  CONSTRAINT ck_batch_left CHECK (portions_left <= portions AND ready_h >= start_h),
  CONSTRAINT fk_batch_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_batch_dish FOREIGN KEY (dish_id) REFERENCES dish (id),
  CONSTRAINT fk_batch_storage FOREIGN KEY (storage_id) REFERENCES game_storage (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Mẻ nấu (và món thừa)';

CREATE TABLE batch_package (
  batch_id      BIGINT UNSIGNED NOT NULL,
  package_id    BIGINT UNSIGNED NOT NULL,
  grams_used    DECIMAL(10,2) NOT NULL COMMENT 'Người chơi chọn: lấy bao nhiêu từ khay này',
  freshness     DECIMAL(5,2)  NOT NULL COMMENT 'Độ tươi lúc lấy',
  start_temp_c  DECIMAL(6,1)  NOT NULL COMMENT 'Nhiệt độ ban đầu đưa vào bếp (đã tính băng)',
  PRIMARY KEY (batch_id, package_id),
  CONSTRAINT fk_bp_batch FOREIGN KEY (batch_id) REFERENCES batch (id) ON DELETE CASCADE,
  CONSTRAINT fk_bp_pkg FOREIGN KEY (package_id) REFERENCES package (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Truy xuất: mẻ nào dùng gói nào';

CREATE TABLE visit (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id           BIGINT UNSIGNED NOT NULL,
  game_day          INT UNSIGNED  NOT NULL,
  arrive_h          DECIMAL(5,2)  NOT NULL,
  character_type_id TINYINT UNSIGNED NOT NULL,
  character_id      INT UNSIGNED  NULL COMMENT 'NULL = khách vãng lai',
  wait_min          DECIMAL(5,1)  NULL,
  outcome           ENUM('an','bo_ve_vi_cho','het_mon','khong_goi','dong_cua') NOT NULL,
  sick              BOOLEAN       NOT NULL DEFAULT FALSE,
  satisfaction      DECIMAL(4,3)  NULL,
  PRIMARY KEY (id),
  KEY ix_visit_game_day (game_id, game_day),
  CONSTRAINT fk_visit_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE,
  CONSTRAINT fk_visit_type FOREIGN KEY (character_type_id) REFERENCES character_type (id),
  CONSTRAINT fk_visit_char FOREIGN KEY (character_id) REFERENCES game_character (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Lượt khách';

CREATE TABLE sale_item (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  visit_id      BIGINT UNSIGNED NOT NULL,
  batch_id      BIGINT UNSIGNED NOT NULL,
  price         DECIMAL(14,2) NOT NULL,
  currency_id   TINYINT UNSIGNED NOT NULL,
  refunded      BOOLEAN       NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id),
  KEY ix_sale_batch (batch_id),
  CONSTRAINT fk_sale_visit FOREIGN KEY (visit_id) REFERENCES visit (id) ON DELETE CASCADE,
  CONSTRAINT fk_sale_batch FOREIGN KEY (batch_id) REFERENCES batch (id),
  CONSTRAINT fk_sale_currency FOREIGN KEY (currency_id) REFERENCES currency (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Món đã bán trong một lượt khách';

CREATE TABLE day_summary (
  game_id       BIGINT UNSIGNED NOT NULL,
  game_day      INT UNSIGNED  NOT NULL,
  revenue       DECIMAL(14,2) NOT NULL,
  am_te         DECIMAL(14,2) NOT NULL,
  cogs          DECIMAL(14,2) NOT NULL,
  waste         DECIMAL(14,2) NOT NULL,
  refund        DECIMAL(14,2) NOT NULL DEFAULT 0,
  spend         DECIMAL(14,2) NOT NULL,
  profit        DECIMAL(14,2) AS (revenue - cogs - waste) STORED,
  rep_human_end DECIMAL(4,3)  NOT NULL,
  rep_ghost_end DECIMAL(4,3)  NOT NULL,
  PRIMARY KEY (game_id, game_day),
  CONSTRAINT fk_ds_game FOREIGN KEY (game_id) REFERENCES game (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Tổng kết ngày';

SET FOREIGN_KEY_CHECKS = 1;

-- ------------------------------------------------------------------ Dữ liệu danh mục cố định
INSERT INTO category (code, name, sort_order) VALUES
 ('TH','Thịt',1),('HS','Hải sản - Cá',2),('TD','Trứng - Đậu',3),('RL','Rau lá',4),('CQ','Củ - Quả rau',5),('NR','Nấm - Rong biển',6),
 ('HL','Hương liệu tươi',7),('TB','Tinh bột',8),('GV','Gia vị khô',9),('NC','Nước chấm - Sốt',10),('DB','Dầu - Béo - Ngọt',11),('DT','Dược thiện',12),
 ('TC','Trái cây',13),('NU','Nước - Dung môi',14);
INSERT INTO storage_type (code, name, temp_c, h_w_m2k, is_cold) VALUES
 ('tui','Túi đi chợ',NULL,7,FALSE),('ngoai','Bàn bếp (để ngoài)',NULL,7,FALSE),('kho','Tủ khô',NULL,7,FALSE),
 ('mat','Ngăn mát',4,7,TRUE),('dong','Ngăn đông',-18,7,TRUE),('nuoc','Ngâm nước lạnh',15,100,FALSE);
INSERT INTO currency (code, name) VALUES ('VND','Tiền'),('AMTE','Tiền âm');
INSERT INTO character_type (code, name, currency_id, patience_min) VALUES ('nguoi','Người',1,15),('ma','Ma',2,30);
INSERT INTO region (name) VALUES ('Miền Bắc'),('Miền Trung'),('Miền Nam'),('Người Hoa');

INSERT INTO promotion_rule (name, fresh_below, price_factor) VALUES ('Kém tươi: giảm 20 %', 70, 0.8), ('Kém tươi nhiều: giảm 40 %', 55, 0.6);
INSERT INTO secondary_unit (code, name, measure) VALUES ('g','Gam','khoi_luong'),('ml','Mi-li-lít','the_tich'),('qua','Quả','dem'),('la','Lá','dem');

-- ------------------------------------------------------------------ Truy vấn mẫu
-- Độ tươi trung bình khi trộn nhiều khay trong một mẻ (BR-58): F = Σ(g × F) / Σ g
-- SELECT bp.batch_id, SUM(bp.grams_used * bp.freshness) / SUM(bp.grams_used) AS do_tuoi_tb
-- FROM batch_package bp JOIN package p ON p.id = bp.package_id JOIN product pr ON pr.id = p.product_id
-- WHERE pr.ingredient_id = ? GROUP BY bp.batch_id;
-- Tổng giỏ hàng: SELECT SUM(units * unit_price) FROM cart_item WHERE game_id = ?;
-- Hàng trong ngăn mát của một lượt chơi, chia theo danh mục, hết hạn trước lên trước:
-- SELECT c.name AS danh_muc, i.name, p.code, p.exp_day - g.game_day AS con_han_ngay, p.share_used
-- FROM package p JOIN game g ON g.id = p.game_id JOIN game_storage gs ON gs.id = p.game_storage_id
--   JOIN storage_type st ON st.id = gs.storage_type_id AND st.code = 'mat'
--   JOIN product pr ON pr.id = p.product_id JOIN ingredient i ON i.id = pr.ingredient_id
--   JOIN subcategory sc ON sc.id = i.subcategory_id JOIN category c ON c.id = sc.category_id
-- WHERE p.game_id = ? AND p.status = 'active' ORDER BY c.sort_order, p.exp_day;
