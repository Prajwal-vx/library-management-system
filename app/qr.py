"""Small dependency-free QR encoder for version 4-L copy-location links."""

SIZE = 33
DATA_CODEWORDS = 80
ECC_CODEWORDS = 20


def _gf_mul(x: int, y: int) -> int:
    result = 0
    while y:
        if y & 1:
            result ^= x
        y >>= 1
        x <<= 1
        if x & 0x100:
            x ^= 0x11D
    return result


def _rs_generator(degree: int) -> list[int]:
    polynomial = [1]
    root = 1
    for _ in range(degree):
        next_poly = [0] * (len(polynomial) + 1)
        for i, coefficient in enumerate(polynomial):
            next_poly[i] ^= coefficient
            next_poly[i + 1] ^= _gf_mul(coefficient, root)
        polynomial = next_poly
        root = _gf_mul(root, 2)
    return polynomial


def _format_bits(mask: int) -> int:
    # Error correction level L is encoded as 01.
    value = (1 << 3) | mask
    remainder = value << 10
    for bit in range(14, 9, -1):
        if (remainder >> bit) & 1:
            remainder ^= 0x537 << (bit - 10)
    return ((value << 10) | remainder) ^ 0x5412


def _encode_data(payload: bytes) -> list[int]:
    if len(payload) > 78:
        raise ValueError("Copy link is too long for this QR encoder")
    bits: list[int] = [0, 1, 0, 0]
    count = len(payload)
    bits.extend((count >> shift) & 1 for shift in range(7, -1, -1))
    for byte in payload:
        bits.extend((byte >> shift) & 1 for shift in range(7, -1, -1))
    capacity = DATA_CODEWORDS * 8
    bits.extend([0] * min(4, capacity - len(bits)))
    while len(bits) % 8:
        bits.append(0)
    data = [sum(bits[i + j] << (7 - j) for j in range(8)) for i in range(0, len(bits), 8)]
    pad = (0xEC, 0x11)
    index = 0
    while len(data) < DATA_CODEWORDS:
        data.append(pad[index % 2])
        index += 1
    message = data + [0] * ECC_CODEWORDS
    generator = _rs_generator(ECC_CODEWORDS)
    for i in range(DATA_CODEWORDS):
        factor = message[i]
        if factor:
            for j, coefficient in enumerate(generator):
                message[i + j] ^= _gf_mul(coefficient, factor)
    return data + message[DATA_CODEWORDS:]


def qr_matrix(value: str) -> list[list[bool]]:
    words = _encode_data(value.encode("utf-8"))
    bitstream = [(word >> shift) & 1 for word in words for shift in range(7, -1, -1)]
    matrix: list[list[bool | None]] = [[None] * SIZE for _ in range(SIZE)]

    def finder(top: int, left: int):
        for dy in range(-1, 8):
            for dx in range(-1, 8):
                y, x = top + dy, left + dx
                if 0 <= y < SIZE and 0 <= x < SIZE:
                    if 0 <= dy <= 6 and 0 <= dx <= 6:
                        matrix[y][x] = (dy in (0, 6) or dx in (0, 6) or (2 <= dy <= 4 and 2 <= dx <= 4))
                    else:
                        matrix[y][x] = False

    finder(0, 0)
    finder(0, SIZE - 7)
    finder(SIZE - 7, 0)

    # Version 4 has one alignment pattern at (26, 26).
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            matrix[26 + dy][26 + dx] = max(abs(dx), abs(dy)) != 1

    for i in range(8, SIZE - 8):
        if matrix[6][i] is None:
            matrix[6][i] = i % 2 == 0
        if matrix[i][6] is None:
            matrix[i][6] = i % 2 == 0

    # Reserve and populate both format-information copies for mask pattern 0.
    fmt = _format_bits(0)
    for i in range(6): matrix[i][8] = bool((fmt >> i) & 1)
    matrix[7][8] = bool((fmt >> 6) & 1)
    matrix[8][8] = bool((fmt >> 7) & 1)
    matrix[8][7] = bool((fmt >> 8) & 1)
    for i in range(9, 15): matrix[8][14 - i] = bool((fmt >> i) & 1)
    for i in range(7): matrix[SIZE - 1 - i][8] = bool((fmt >> i) & 1)
    for i in range(7, 15): matrix[8][SIZE - 15 + i] = bool((fmt >> i) & 1)
    matrix[SIZE - 8][8] = True

    bit_index = 0
    upward = True
    right = SIZE - 1
    while right >= 1:
        if right == 6:
            right -= 1
        rows = range(SIZE - 1, -1, -1) if upward else range(SIZE)
        for y in rows:
            for x in (right, right - 1):
                if matrix[y][x] is None:
                    value_bit = bitstream[bit_index] if bit_index < len(bitstream) else 0
                    bit_index += 1
                    matrix[y][x] = bool(value_bit ^ (int((y + x) % 2 == 0)))
        upward = not upward
        right -= 2
    return [[bool(cell) for cell in row] for row in matrix]


def qr_svg(value: str) -> str:
    matrix = qr_matrix(value)
    quiet = 4
    size = SIZE + quiet * 2
    paths = []
    for y, row in enumerate(matrix):
        for x, dark in enumerate(row):
            if dark:
                paths.append(f"M{x + quiet},{y + quiet}h1v1h-1z")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" role="img" '
            f'aria-label="QR code for copy location"><rect width="100%" height="100%" fill="#fff"/>'
            f'<path d="{"".join(paths)}" fill="#000"/></svg>')
