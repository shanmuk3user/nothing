// A laptop battery for the test machine: 60 % and running on it (no charger).
DefinitionBlock ("battery.aml", "SSDT", 2, "TEST", "BATTERY", 0x00000001)
{
    Scope (\_SB)
    {
        Device (BAT0)
        {
            Name (_HID, EisaId ("PNP0C0A"))
            Name (_UID, Zero)
            Method (_STA, 0, NotSerialized) { Return (0x1F) }
            Method (_BIF, 0, NotSerialized)
            {
                Return (Package (0x0D)
                {
                    One,            // capacity in mAh
                    0x1388,         // design capacity 5000
                    0x1388,         // last full charge
                    One,            // rechargeable
                    0x2EE0,         // 12000 mV
                    0x01F4,         // warning level
                    0x00FA,         // low level
                    0x0A,
                    0x0A,
                    "Test battery",
                    "0001",
                    "LION",
                    "Test"
                })
            }
            Method (_BST, 0, NotSerialized)
            {
                Return (Package (0x04)
                {
                    One,            // discharging
                    0x03E8,         // 1000 mA
                    0x0BB8,         // 3000 mAh left: 60 %
                    0x2EE0
                })
            }
        }
        Device (ADP0)
        {
            Name (_HID, "ACPI0003")
            Method (_STA, 0, NotSerialized) { Return (0x0F) }
            Method (_PSR, 0, NotSerialized) { Return (Zero) }
            Name (_PCL, Package (0x01) { \_SB })
        }
    }
}
