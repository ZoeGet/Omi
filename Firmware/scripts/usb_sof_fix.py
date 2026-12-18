import argparse
import hashlib
import json
from pathlib import Path


EXPECTED_SHA256 = "d0a8ca606c2729c8522a041113285dbf27033c22a5a6af8649a7305ffe84c449"
OLD_BLOCK = """  if (s_usb_serial_jtag_conn_status != sof_received) {
    if (!sof_received) {
      if (remaining_allowed_no_sof_ticks > 0) {
        remaining_allowed_no_sof_ticks--;
      } else {
        s_usb_serial_jtag_conn_status = false;
      }
    } else {
      s_usb_serial_jtag_conn_status = true;
      remaining_allowed_no_sof_ticks = ALLOWED_NO_SOF_TICKS;
    }
  }"""
NEW_BLOCK = """  if (!sof_received) {
    if (remaining_allowed_no_sof_ticks > 0) {
      remaining_allowed_no_sof_ticks--;
    } else {
      s_usb_serial_jtag_conn_status = false;
    }
  } else {
    //  每次观测到 SOF 都重置原有连续缺失预算 / Reset the existing consecutive-miss budget on every observed SOF
    s_usb_serial_jtag_conn_status = true;
    remaining_allowed_no_sof_ticks = ALLOWED_NO_SOF_TICKS;
  }"""


TX_FLUSH = "usb_serial_jtag_ll_txfifo_flush();"
TX_ARM = "if(connected) usb_serial_jtag_ll_ena_intr_mask(USB_SERIAL_JTAG_INTR_SERIAL_IN_EMPTY);"
TX_GUARD = """//  已有空端点中断时直接使能，避免先提交空包 / Arm a pending empty endpoint directly without first submitting an empty packet
if (usb_serial_jtag_ll_txfifo_writable() && !USB_SERIAL_JTAG.int_raw.serial_in_empty_int_raw) {
    usb_serial_jtag_ll_txfifo_flush();
}"""
TX_POP = "            size_t queued_size = 0;"
TX_FIFO = "                usb_serial_jtag_ll_write_txfifo(queued_buff, queued_size);"
TX_END = """            } else if (omiFullPacket) {
                //  队列恰好在满包结束时补发零长包 / Terminate a drained stream ending on a full packet with a zero-length packet
                omiFullPacket = false;
                usb_serial_jtag_ll_clr_intsts_mask(USB_SERIAL_JTAG_INTR_SERIAL_IN_EMPTY);
                usb_serial_jtag_ll_txfifo_flush();
            }"""


def patch_source(raw, *, tx_test=False):
    if hashlib.sha256(raw).hexdigest() != EXPECTED_SHA256:
        raise ValueError("Unverified HWCDC source; re-audit before enabling the isolated SOF fix")
    text = raw.decode("utf-8").replace("\r\n", "\n")
    if text.count(OLD_BLOCK) != 1:
        raise ValueError("Expected exactly one audited SOF detection block")
    text = text.replace(OLD_BLOCK, NEW_BLOCK)
    if tx_test:
        for indent in (" " * 12, " " * 16):
            original = "\n" + indent + TX_FLUSH + "\n" + indent + TX_ARM
            if text.count(original) != 1:
                raise ValueError("Expected the audited HWCDC write kick before interrupt enable")
            replacement = TX_GUARD.replace("\n", "\n" + indent)
            text = text.replace(original, original.replace(TX_FLUSH, replacement))
        tail = "            }\n        } else {\n            usb_serial_jtag_ll_clr_intsts_mask(USB_SERIAL_JTAG_INTR_SERIAL_IN_EMPTY);"
        for marker in (TX_POP, TX_FIFO, tail):
            if text.count(marker) != 1:
                raise ValueError("Unexpected HWCDC IN endpoint handler")
        text = text.replace(TX_POP, "            static bool omiFullPacket = false;\n" + TX_POP)
        text = text.replace(TX_FIFO, "                omiFullPacket = usb_serial_jtag_ll_write_txfifo(queued_buff, queued_size) == 64;")
        text = text.replace(tail, TX_END + tail[tail.index("\n"):])
    return text.encode("utf-8")


def tick_function(text):
    start = text.index("static void IRAM_ATTR usb_serial_jtag_sof_tick_hook(void)")
    end = text.index("// runs on Core 0", start)
    return text[start:end]


def generate(source, output, *, tx_test):
    if output.resolve() == source.resolve():
        raise ValueError("Output must differ from the installed SDK source")
    patched = patch_source(source.read_bytes(), tx_test=tx_test)
    output.parent.mkdir(parents=True, exist_ok=True)
    if not output.exists() or output.read_bytes() != patched:
        output.write_bytes(patched)
    return patched


if "Import" in globals():
    Import("env")
    mode = env.GetProjectOption("custom_usb_patch")
    if mode not in ("sof", "sof_tx"):
        raise ValueError("Unknown USB patch mode")
    #  仅在本环境替换编译输入，保留 SDK 原文件 / Replace the build input only for this environment, leaving the SDK intact
    core = Path(env.PioPlatform().get_package_dir("framework-arduinoespressif32")) / "cores/esp32/HWCDC.cpp"
    output = Path(env.subst("$BUILD_DIR")) / "omi-usb/HWCDC.cpp"
    generate(core, output, tx_test=mode == "sof_tx")
    env.AddBuildMiddleware(lambda node: env.File(str(output)), "*/HWCDC.cpp")
elif __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate an isolated, audited HWCDC source copy; never edit the installed SDK")
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--tx-test", action="store_true")
    args = parser.parse_args()
    patched = generate(args.source, args.output, tx_test=args.tx_test)
    print(json.dumps(dict(usbSofFix="consecutive-misses", originalSha256=EXPECTED_SHA256,
                         patchedSha256=hashlib.sha256(patched).hexdigest(), sdkThresholdUnchanged=True)))
