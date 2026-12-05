using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CodeSage.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddExternalAuthTickets : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ExternalAuthTickets",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    TicketHash = table.Column<string>(type: "text", nullable: false),
                    ReturnUrl = table.Column<string>(type: "text", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExternalAuthTickets", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ExternalAuthTickets_Users_OwnerId",
                        column: x => x.OwnerId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ExternalAuthTickets_ExpiresAt",
                table: "ExternalAuthTickets",
                column: "ExpiresAt");

            migrationBuilder.CreateIndex(
                name: "IX_ExternalAuthTickets_OwnerId",
                table: "ExternalAuthTickets",
                column: "OwnerId");

            migrationBuilder.CreateIndex(
                name: "IX_ExternalAuthTickets_TicketHash",
                table: "ExternalAuthTickets",
                column: "TicketHash",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ExternalAuthTickets");
        }
    }
}
