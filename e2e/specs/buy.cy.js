const apiUrl = Cypress.expose('apiUrl')

let token
let budgetItem
let subItem
let stark
let oscorp
let baselineBuyIds = []

const authHeaders = () => ({ Authorization: `Bearer ${token}` })

const pickOption = (inputSelector, label) => {
  cy.get(inputSelector).click()
  cy.get(inputSelector)
    .invoke('attr', 'aria-controls')
    .then((menuId) => {
      cy.get(`[id="${menuId}"]`).should('be.visible')
      cy.contains(`[id="${menuId}"] .q-item`, label).should('be.visible').click()
      cy.get('body').should(($body) => {
        const menu = $body.find(`[id="${menuId}"]`)
        if (menu.length) {
          expect(Cypress.dom.isVisible(menu[0]), 'options menu closed').to.eq(false)
        }
      })
    })
}

const pickDate = (label, day, onPicked) => {
  cy.get(`.q-dialog input[aria-label="${label}"]`).click()
  cy.get('.q-date .q-date__calendar-item--in button')
    .filter((_, button) => button.textContent.trim() === String(day))
    .should('have.length', 1)
    .click()
  cy.get('.q-dialog .text-h6').click()
  cy.get('.q-date').should('not.exist')
  cy.get(`.q-dialog input[aria-label="${label}"]`).invoke('val').then(onPicked)
}

const fillInput = (label, value) => {
  cy.get(`.q-dialog input[aria-label="${label}"]`)
    .focus()
    .invoke('val', '')
    .trigger('input')
    .trigger('change')
    .should('have.value', '')
    .type(value)
    .should('have.value', value)
}

const toIsoDate = (value) => {
  const [year, month, day] = value.split(/[-/]/).map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toISOString()
}

const toDisplayDate = (value) => {
  const [year, month, day] = value.split(/[-/]/).map(Number)
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
}

const rowByTicket = (reference) =>
  cy
    .get('tbody tr')
    .filter((_, element) => Cypress.$(element).find('td').eq(9).text().trim() === reference)

const expectBuyRow = (reference, cells) => {
  rowByTicket(reference)
    .should('have.length', 1)
    .within(() => {
      cells.forEach((text, index) => {
        cy.get('td').eq(index).should('have.text', text)
      })
      cy.get('td').eq(10).find('button').should('have.length', 1)
    })
}

describe('Buy List', () => {
  before(() => {
    cy.env(['userEmail', 'userPassword']).then((env) => {
      cy.request('POST', `${apiUrl}/login`, {
        email: env.userEmail,
        password: env.userPassword,
      }).then((response) => {
        token = response.body.token

        cy.request({
          url: `${apiUrl}/budget-items`,
          headers: authHeaders(),
        }).then((budgetItemsResponse) => {
          budgetItem = budgetItemsResponse.body.find((item) => item.name === 'Armes')
          expect(budgetItem, 'seed budget item Armes').to.exist
        })
      })
    })
  })

  beforeEach(() => {
    cy.viewport(1280, 900)
    cy.intercept('GET', '**/buys*').as('getBuys')
    cy.login()
    cy.visit('/#/buy/list')
    cy.wait('@getBuys')
    cy.contains('tbody tr', 'FRA-2026-001').should('be.visible')

    cy.request({
      url: `${apiUrl}/budget-items/${budgetItem.id}/sub-items`,
      headers: authHeaders(),
    }).then((subItemsResponse) => {
      subItem = subItemsResponse.body.find((item) => item.name === 'armadura Ironman')
      expect(subItem, 'seed sub item armadura Ironman').to.exist
    })

    cy.request({
      url: `${apiUrl}/suppliers`,
      headers: authHeaders(),
    }).then((suppliersResponse) => {
      stark = suppliersResponse.body.find((supplier) => supplier.name === 'Stark Industries')
      oscorp = suppliersResponse.body.find((supplier) => supplier.name === 'Oscorp')
      expect(stark, 'seed supplier Stark Industries').to.exist
      expect(oscorp, 'seed supplier Oscorp').to.exist
    })

    cy.request({
      url: `${apiUrl}/buys`,
      headers: authHeaders(),
    }).then((response) => {
      baselineBuyIds = response.body.map((buy) => buy.id)
    })
  })

  afterEach(() => {
    if (!token) return

    cy.request({
      url: `${apiUrl}/buys`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.filter((buy) => !baselineBuyIds.includes(buy.id))
      return cy.wrap(created).each((buy) => {
        cy.request({
          method: 'DELETE',
          url: `${apiUrl}/buys/${buy.id}`,
          headers: authHeaders(),
        })
      })
    })
  })

  it('creates a new buy', () => {
    const bodies = []
    let createdId
    let buyedDate
    let createdDate

    cy.intercept('GET', '**/budget-items/*/sub-items').as('getSubItems')
    cy.intercept('POST', '**/buys', (request) => {
      bodies.push(request.body)
      request.continue()
    }).as('createBuy')

    cy.contains('button', 'Nova compra').click()
    cy.contains('.q-dialog', 'Afegir nova compra').should('be.visible')

    pickOption('.q-dialog input[aria-label="Partida pressupostària *"]', 'Armes')
    cy.wait('@getSubItems')
    pickOption('.q-dialog input[aria-label="Subpartida *"]', 'armadura Ironman')
    pickOption('.q-dialog input[aria-label="Proveïdor *"]', 'Stark Industries')
    fillInput('Quantitat *', '250.75')
    pickOption('.q-dialog input[aria-label="Mètode de pagament *"]', 'efectiu')
    fillInput('Número de factura o tiquet', 'FRA-2026-100')
    pickDate('Data de pagament', 15, (value) => {
      buyedDate = value
    })
    fillInput("Nom de l'arxiu associat", 'factura-compra.pdf')
    pickDate('Data de facturació', 20, (value) => {
      createdDate = value
    })
    fillInput('Descripció', 'compra de prova')
    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '250.75')
    cy.contains('.q-dialog button', 'Guardar').click()

    cy.wait('@createBuy').then((interception) => {
      expect(interception.response.statusCode).to.eq(200)
      createdId = interception.response.body.id
      expect(createdId).to.be.a('number')
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getBuys')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        subItemFk: subItem.id,
        supplierFk: stark.id,
        amount: 250.75,
        payMethod: 'efectiu',
        ticketReference: 'FRA-2026-100',
        buyed: toIsoDate(buyedDate),
        digitizedDocument: 'factura-compra.pdf',
        created: toIsoDate(createdDate),
        description: 'compra de prova',
      })
    })
    cy.get('tbody tr').should('have.length', baselineBuyIds.length + 1)
    cy.then(() =>
      expectBuyRow('FRA-2026-100', [
        'Armes',
        'armadura Ironman',
        'Stark Industries',
        '250.75 €',
        'efectiu',
        toDisplayDate(buyedDate),
        'factura-compra.pdf',
        toDisplayDate(createdDate),
        'compra de prova',
        'FRA-2026-100',
      ]),
    )

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/buys/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include({
        subItemFk: subItem.id,
        supplierFk: stark.id,
        amount: 250.75,
        payMethod: 'efectiu',
        ticketReference: 'FRA-2026-100',
        digitizedDocument: 'factura-compra.pdf',
        description: 'compra de prova',
      })
      expect(response.body.fallaYearFk).to.eq(2027)
      expect(response.body.buyed.slice(0, 10)).to.eq(toIsoDate(buyedDate).slice(0, 10))
      expect(response.body.created.slice(0, 10)).to.eq(toIsoDate(createdDate).slice(0, 10))
    })
  })

  it('updates an existing buy', () => {
    let createdId
    const bodies = []
    let requestedUrl
    let buyedDate
    let createdDate

    cy.request({
      method: 'POST',
      url: `${apiUrl}/buys`,
      headers: authHeaders(),
      body: {
        subItemFk: subItem.id,
        supplierFk: stark.id,
        amount: 240,
        payMethod: 'efectiu',
        ticketReference: 'FRA-2026-050',
        buyed: '2027-02-15T00:00:00.000Z',
        digitizedDocument: 'factura-inicial.pdf',
        created: '2027-02-20T00:00:00.000Z',
        description: 'compra inicial',
      },
    }).then((response) => {
      createdId = response.body.id
    })
    cy.reload()
    cy.wait('@getBuys')

    cy.intercept('GET', '**/budget-items/*/sub-items').as('getSubItems')
    cy.intercept('PATCH', '**/buys/*', (request) => {
      bodies.push(request.body)
      requestedUrl = request.url
      request.continue()
    }).as('updateBuy')

    rowByTicket('FRA-2026-050').find('button').first().click()
    cy.contains('.q-dialog', 'Editar compra').should('be.visible')
    cy.wait('@getSubItems')

    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '240')
    cy.get('.q-dialog input[aria-label="Número de factura o tiquet"]').should(
      'have.value',
      'FRA-2026-050',
    )
    cy.get('.q-dialog input[aria-label="Data de pagament"]').should('have.value', '2027-02-15')
    cy.get(`.q-dialog input[aria-label="Nom de l'arxiu associat"]`).should(
      'have.value',
      'factura-inicial.pdf',
    )
    cy.get('.q-dialog input[aria-label="Data de facturació"]').should('have.value', '2027-02-20')
    cy.get('.q-dialog input[aria-label="Descripció"]').should('have.value', 'compra inicial')

    pickOption('.q-dialog input[aria-label="Proveïdor *"]', 'Oscorp')
    pickOption('.q-dialog input[aria-label="Mètode de pagament *"]', 'banc')
    fillInput('Quantitat *', '310.5')
    fillInput('Número de factura o tiquet', 'FRA-2026-051')
    pickDate('Data de pagament', 18, (value) => {
      buyedDate = value
    })
    fillInput("Nom de l'arxiu associat", 'factura-actualitzada.pdf')
    pickDate('Data de facturació', 23, (value) => {
      createdDate = value
    })
    fillInput('Descripció', 'compra modificada')
    cy.get('.q-dialog input[aria-label="Quantitat *"]').should('have.value', '310.5')
    cy.contains('.q-dialog button', 'Actualitzar').click()

    cy.wait('@updateBuy').then((interception) => {
      expect(interception.response.statusCode).to.eq(204)
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getBuys')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal({
        subItemFk: subItem.id,
        supplierFk: oscorp.id,
        amount: 310.5,
        payMethod: 'banc',
        ticketReference: 'FRA-2026-051',
        buyed: toIsoDate(buyedDate),
        digitizedDocument: 'factura-actualitzada.pdf',
        created: toIsoDate(createdDate),
        description: 'compra modificada',
      })
      expect(requestedUrl).to.contain(`/buys/${createdId}`)
    })
    cy.get('tbody tr').should('have.length', baselineBuyIds.length + 1)
    rowByTicket('FRA-2026-050').should('have.length', 0)
    cy.then(() =>
      expectBuyRow('FRA-2026-051', [
        'Armes',
        'armadura Ironman',
        'Oscorp',
        '310.5 €',
        'banc',
        toDisplayDate(buyedDate),
        'factura-actualitzada.pdf',
        toDisplayDate(createdDate),
        'compra modificada',
        'FRA-2026-051',
      ]),
    )

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/buys/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include({
        subItemFk: subItem.id,
        supplierFk: oscorp.id,
        amount: 310.5,
        payMethod: 'banc',
        ticketReference: 'FRA-2026-051',
        digitizedDocument: 'factura-actualitzada.pdf',
        description: 'compra modificada',
      })
      expect(response.body.fallaYearFk).to.eq(2027)
      expect(response.body.buyed.slice(0, 10)).to.eq(toIsoDate(buyedDate).slice(0, 10))
      expect(response.body.created.slice(0, 10)).to.eq(toIsoDate(createdDate).slice(0, 10))
    })
  })
})
